import { supabaseService } from '@/lib/supabase/service';
import { emailValido, normalizarEmail } from '@/lib/identity/normalize';
import { entregarEvento, type ResultadoEntrega } from '@/lib/ingest/entregar-ao-produto';
import { enfileirarEmailsDoEvento } from '@/lib/email/disparo';

/**
 * Processa um evento já gravado: resolve o cliente e registra o pagamento.
 *
 * O que este arquivo deliberadamente NÃO faz: decidir plano, cota ou acesso.
 * Essa lógica é específica de cada produto (tiers por valor pago com
 * tolerância de centavos, instâncias aditivas sobre uma base, desktop_valid_until)
 * e continua morando lá. O Cuscuz registra e, na fase seguinte, entrega.
 */

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * O `?ref=` do gateway só vira `external_user_id` se tiver a FORMA do id do
 * produto.
 *
 * O ZapTurboMax põe o `profiles.id` no `?ref=` do checkout, e foi daí que veio
 * a suposição de que todo `ref` é um id de usuário. Não é: a Cakto preenche o
 * parâmetro com o que estiver no link, e as compras do ZapFlows chegaram com
 * códigos curtos de rastreio (`8JQVEJ7`). Gravados como `external_user_id`,
 * eles produziam uma conta que parece ligada ao produto e não está — qualquer
 * escrita no conector (`/v1/users/8JQVEJ7/plan`) responderia "conta não
 * encontrada", e o roteamento por refId passaria a casar com rastreio de
 * marketing.
 *
 * NULL é melhor que um palpite: conta sem id externo é um estado que a
 * sincronização resolve na próxima rodada, com o id verdadeiro.
 */
function refUtilComoIdDeUsuario(ref: string | null, formato: string): string | null {
  if (!ref) return null;
  if (formato === 'any') return ref;
  return UUID.test(ref) ? ref : null;
}

/** Status do pagamento por tipo de evento. null = evento sem pagamento. */
const STATUS_POR_EVENTO: Record<string, string | null> = {
  purchase_approved: 'paid',
  subscription_created: 'paid',
  subscription_renewed: 'paid',
  /*
   * Explícito, e não ausente por esquecimento: pedir reembolso não devolve
   * dinheiro. Marcar o pagamento como `refunded` aqui tiraria a venda do
   * faturamento no instante do pedido — e um pedido negado nunca a traria de
   * volta. O status muda quando chegar o `refund`.
   */
  refund_requested: null,
  refund: 'refunded',
  chargeback: 'chargedback',
  purchase_refused: 'refused',
  subscription_renewal_refused: 'refused',
  pix_gerado: 'scheduled',
  boleto_gerado: 'scheduled',
  picpay_gerado: 'scheduled',
  subscription_canceled: null,
  checkout_abandonment: null,
};

interface EventoRow {
  id: string;
  product_id: string | null;
  gateway_id: string;
  env: string;
  event_type: string | null;
  external_order_id: string | null;
  ref_id: string | null;
  customer_email: string | null;
  customer_name: string | null;
  customer_phone: string | null;
  amount_cents: number | null;
  payment_method: string | null;
  paid_at: string | null;
  normalized_json: { offer_name?: string | null } | null;
}

export interface OpcoesProcessamento {
  /**
   * Não entrega ao produto. É o caso de todo evento PUXADO da API do produto:
   * ele já o recebeu e aplicou, reenviar repetiria a liberação.
   */
  semEntrega?: boolean;
  /** Não enfileira e-mail (backfill de eventos antigos). */
  semEmail?: boolean;
}

export async function processarEvento(
  eventoId: string,
  opcoes: OpcoesProcessamento = {},
): Promise<void> {
  const { data, error } = await supabaseService
    .from('billing_events')
    .select(
      'id, product_id, gateway_id, env, event_type, external_order_id, ref_id, customer_email, customer_name, customer_phone, amount_cents, payment_method, paid_at, normalized_json',
    )
    .eq('id', eventoId)
    .maybeSingle();

  if (error || !data) throw new Error(`Evento ${eventoId} não encontrado`);
  const ev = data as EventoRow;

  // Sem dono não há o que aplicar: o evento espera atribuição na tela de
  // integração. Não é erro, então não marca process_error.
  if (!ev.product_id) return;

  try {
    const comDono = ev as EventoRow & { product_id: string };
    const customerId = await resolverCliente(comDono);
    await registrarPagamento(comDono, customerId);

    /*
     * Entrega ao produto, para ELE criar a conta e liberar o plano.
     *
     * Acontece depois de registrar cliente e pagamento, nesta ordem de
     * propósito: se a entrega falhar, o evento continua marcado como não
     * processado e o cron retenta — mas o registro financeiro já está no
     * armazém e não se perde.
     */
    const entrega: ResultadoEntrega = opcoes.semEntrega
      ? {
          entregue: false,
          motivo: `puxado da API do produto: ele já aplicou${opcoes.semEmail ? ' (backfill, sem e-mail)' : ''}`,
        }
      : await entregarEvento(ev.id);

    /*
     * Enfileira o e-mail DEPOIS da entrega e fora do try principal.
     *
     * Fora porque uma falha no e-mail não pode desfazer um pagamento já
     * registrado nem fazer o cron reprocessar a entrega — o pior caso vira
     * "cliente liberado sem receber o aviso", que se conserta com uma
     * drenagem, e não "cobrança reprocessada", que não se conserta.
     *
     * Depois porque a boas-vindas costuma depender do que a entrega criou.
     */
    let avisoEmail: string | null = null;
    if (!opcoes.semEmail) try {
      const fila = await enfileirarEmailsDoEvento(ev.id, {
        senhaInicial: entrega.entregue ? (entrega.senhaInicial ?? null) : null,
      });
      if (fila.enfileirados === 0 && fila.motivos.length > 0) avisoEmail = fila.motivos[0]!;
    } catch (e) {
      avisoEmail = e instanceof Error ? e.message : String(e);
      console.error('[ingest] falha ao enfileirar e-mail:', avisoEmail);
    }

    await supabaseService
      .from('billing_events')
      .update({
        customer_id: customerId,
        processed_at: new Date().toISOString(),
        process_error: null,
        routing_reason: entrega.entregue
          ? `entregue ao produto (${entrega.via})${entrega.detalhe ? `: ${entrega.detalhe}` : ''}`
          : `não entregue: ${entrega.motivo}`,
        // Registra o destino da entrega como fato: é o que impede uma
        // reatribuição posterior de reescrever um dono que já recebeu escrita.
        ...(entrega.entregue
          ? { delivered_at: new Date().toISOString(), delivered_product_id: ev.product_id }
          : {}),
        ...(avisoEmail ? { process_error: `e-mail: ${avisoEmail}` } : {}),
      })
      .eq('id', ev.id);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await supabaseService
      .from('billing_events')
      .update({
        process_error: msg,
        process_attempts: (await contarTentativas(ev.id)) + 1,
      })
      .eq('id', ev.id);
    throw e;
  }
}

async function contarTentativas(id: string): Promise<number> {
  const { data } = await supabaseService
    .from('billing_events')
    .select('process_attempts')
    .eq('id', id)
    .maybeSingle();
  return (data as { process_attempts: number } | null)?.process_attempts ?? 0;
}

/**
 * Resolve o cliente na ordem que os produtos já usam: refId, depois e-mail.
 *
 * `refId` é o `profiles.id` DAQUELE produto — só tem significado dentro dele,
 * e é por isso que o produto precisa ser conhecido antes (vem do caminho da
 * URL). Os UUIDs de plano seedados são iguais entre ZapTurboMax e GLeads;
 * tratar qualquer id do produto como global seria erro na mesma família.
 */
async function resolverCliente(ev: EventoRow & { product_id: string }): Promise<string | null> {
  const { data: prod } = await supabaseService
    .from('products')
    .select('external_user_id_format')
    .eq('id', ev.product_id)
    .maybeSingle();
  const formato = (prod as { external_user_id_format: string } | null)?.external_user_id_format ?? 'uuid';
  const refComoId = refUtilComoIdDeUsuario(ev.ref_id, formato);

  // 1. refId casando com uma conta já conhecida daquele produto
  if (refComoId) {
    const { data } = await supabaseService
      .from('product_accounts')
      .select('customer_id')
      .eq('product_id', ev.product_id)
      .eq('external_user_id', refComoId)
      .maybeSingle();
    const conta = data as { customer_id: string | null } | null;
    if (conta?.customer_id) return conta.customer_id;
  }

  // 2. e-mail
  if (!emailValido(ev.customer_email)) return null;
  const email = normalizarEmail(ev.customer_email);

  const { data: existente } = await supabaseService
    .from('customers')
    .select('id')
    .eq('email_normalized', email)
    .is('merged_into', null)
    .maybeSingle();

  let customerId = (existente as { id: string } | null)?.id ?? null;

  if (!customerId) {
    const { data: criado, error } = await supabaseService
      .from('customers')
      .insert({
        email_normalized: email,
        display_name: ev.customer_name,
        phone: ev.customer_phone,
      })
      .select('id')
      .single();

    // Corrida: outro evento do mesmo cliente criou a linha entre o SELECT e o
    // INSERT. O índice único resolve; aqui é só reler.
    if (error?.code === '23505') {
      const { data: relido } = await supabaseService
        .from('customers')
        .select('id')
        .eq('email_normalized', email)
        .is('merged_into', null)
        .maybeSingle();
      customerId = (relido as { id: string } | null)?.id ?? null;
    } else if (error || !criado) {
      throw new Error(`Falha ao criar cliente: ${error?.message ?? 'sem retorno'}`);
    } else {
      customerId = (criado as { id: string }).id;
    }
  }

  if (!customerId) return null;

  // 3. vincula a conta do produto, sem inventar o external_user_id quando ele
  //    não veio nem serve: conta órfã é um estado legítimo até a sincronização
  //    preencher com o id de verdade.
  await supabaseService.from('product_accounts').upsert(
    {
      product_id: ev.product_id,
      customer_id: customerId,
      /*
       * Só entra na linha quando tem valor. Mandar `null` aqui apagaria o id
       * verdadeiro que a sincronização já tinha preenchido — o upsert reescreve
       * toda coluna que ele recebe, e a maioria dos eventos chega sem ref útil.
       */
      ...(refComoId ? { external_user_id: refComoId } : {}),
      email_raw: ev.customer_email,
      email_normalized: email,
      full_name: ev.customer_name,
      phone: ev.customer_phone,
      last_synced_at: new Date().toISOString(),
    },
    { onConflict: 'product_id,email_normalized' },
  );

  return customerId;
}

async function registrarPagamento(
  ev: EventoRow & { product_id: string },
  customerId: string | null,
): Promise<void> {
  if (!ev.event_type || !ev.external_order_id) return;

  const status = STATUS_POR_EVENTO[ev.event_type];
  if (!status) return; // evento sem pagamento associado

  const agora = new Date().toISOString();
  const linha: Record<string, unknown> = {
    product_id: ev.product_id,
    gateway_id: ev.gateway_id,
    customer_id: customerId,
    external_order_id: ev.external_order_id,
    env: ev.env,
    status,
    amount_cents: ev.amount_cents,
    payment_method: ev.payment_method,
    offer_name: ev.normalized_json?.offer_name ?? null,
    ref_id: ev.ref_id,
    source_event_id: ev.id,
    source: 'gateway',
    updated_at: agora,
  };

  if (status === 'paid') linha.paid_at = ev.paid_at ?? agora;
  if (status === 'refunded') linha.refunded_at = agora;
  if (status === 'chargedback') linha.chargedback_at = agora;

  const { error } = await supabaseService
    .from('payments')
    .upsert(linha, { onConflict: 'gateway_id,product_id,env,external_order_id' });

  if (error) throw new Error(`Falha ao gravar pagamento: ${error.message}`);
}
