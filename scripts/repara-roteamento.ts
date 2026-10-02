/**
 * Conserta eventos cujo dono contradiz a oferta, e reprocessa.
 *
 *   npx tsx scripts/repara-roteamento.ts [--executa] [--reprocessa]
 *
 * O caso que motivou isto: a oferta `zwomhe2` é do ZapFlows, mas um evento dela
 * ficou no ZapTurboMax. Ele chegou ANTES de a oferta ser mapeada, foi roteado
 * pela regra fraca "e-mail de cliente conhecido" (o cliente tinha conta no ZTM),
 * e a aprendizagem da oferta não o revisitou porque ele já estava `routed`.
 *
 * A varredura é por CONTRADIÇÃO, não por data: enquanto a tabela `offers` for a
 * autoridade sobre quem é dono de uma oferta, qualquer evento que discorde dela
 * está errado — e este script continua servindo depois, sem alteração.
 *
 * Não mexe em: atribuição manual (alguém olhou e decidiu) e evento já ENTREGUE
 * a outro produto (o mundo lá fora não volta atrás) — esses viram relatório.
 */
import { loadSecrets } from '../lib/config/secrets';
import { supabaseService } from '../lib/supabase/service';
import { processarEvento } from '../lib/ingest/process-event';
import { FORCA_DA_REGRA, type RegraRoteamento } from '../lib/ingest/rotear-evento';

interface EventoSuspeito {
  id: string;
  product_id: string | null;
  gateway_id: string;
  external_offer_id: string | null;
  event_type: string | null;
  customer_email: string | null;
  routing_rule: RegraRoteamento | null;
  delivered_at: string | null;
  delivered_product_id: string | null;
  received_at: string;
}

async function main() {
  await loadSecrets();
  const executa = process.argv.includes('--executa');
  const reprocessa = process.argv.includes('--reprocessa');

  const { data: produtos } = await supabaseService.from('products').select('id, slug');
  const nome = new Map(((produtos ?? []) as { id: string; slug: string }[]).map((p) => [p.id, p.slug]));

  const { data: ofertas } = await supabaseService
    .from('offers')
    .select('gateway_id, external_offer_id, product_id')
    .not('product_id', 'is', null);

  const dono = new Map(
    ((ofertas ?? []) as { gateway_id: string; external_offer_id: string; product_id: string }[]).map(
      (o) => [`${o.gateway_id}|${o.external_offer_id}`, o.product_id],
    ),
  );

  if (dono.size === 0) {
    console.log('Nenhuma oferta mapeada. Nada a conferir.');
    return;
  }

  const { data: eventos } = await supabaseService
    .from('billing_events')
    .select(
      'id, product_id, gateway_id, external_offer_id, event_type, customer_email, routing_rule, delivered_at, delivered_product_id, received_at',
    )
    .not('external_offer_id', 'is', null)
    .order('received_at', { ascending: true });

  const corrigir: EventoSuspeito[] = [];
  const intocaveis: { ev: EventoSuspeito; porque: string }[] = [];

  for (const ev of (eventos ?? []) as EventoSuspeito[]) {
    const certo = dono.get(`${ev.gateway_id}|${ev.external_offer_id}`);
    if (!certo || ev.product_id === certo) continue;

    if (ev.routing_rule === 'manual') {
      intocaveis.push({ ev, porque: 'atribuído à mão' });
      continue;
    }
    if (ev.delivered_at && ev.delivered_product_id && ev.delivered_product_id !== certo) {
      intocaveis.push({ ev, porque: `já entregue a ${nome.get(ev.delivered_product_id) ?? '?'}` });
      continue;
    }
    const forca = ev.routing_rule ? FORCA_DA_REGRA[ev.routing_rule] : 0;
    if (forca > FORCA_DA_REGRA.oferta) {
      intocaveis.push({ ev, porque: `regra ${ev.routing_rule} é mais forte que a oferta` });
      continue;
    }
    corrigir.push(ev);
  }

  console.log(`Ofertas mapeadas: ${dono.size}`);
  console.log(`Eventos conferidos: ${(eventos ?? []).length}`);
  console.log(`\nA corrigir: ${corrigir.length}`);
  for (const ev of corrigir) {
    const certo = dono.get(`${ev.gateway_id}|${ev.external_offer_id}`)!;
    console.log(
      `  ${ev.received_at.slice(0, 16)}  ${ev.event_type}  oferta=${ev.external_offer_id}  ` +
        `${nome.get(ev.product_id ?? '') ?? 'sem dono'} -> ${nome.get(certo)}  (regra ${ev.routing_rule ?? 'desconhecida'})  ${ev.customer_email}`,
    );
  }

  if (intocaveis.length > 0) {
    console.log(`\nDeixados como estão: ${intocaveis.length}`);
    for (const { ev, porque } of intocaveis) {
      console.log(`  ${ev.id}  oferta=${ev.external_offer_id}  — ${porque}`);
    }
  }

  if (corrigir.length === 0) return;

  if (!executa) {
    console.log('\n(simulação — rode com --executa para gravar)');
    return;
  }

  for (const ev of corrigir) {
    const certo = dono.get(`${ev.gateway_id}|${ev.external_offer_id}`)!;

    const { error } = await supabaseService
      .from('billing_events')
      .update({
        product_id: certo,
        routing_status: 'routed',
        routing_rule: 'oferta',
        routing_reason: `corrigido: a oferta ${ev.external_offer_id} é do ${nome.get(certo)}`,
        processed_at: null,
      })
      .eq('id', ev.id);

    if (error) {
      console.error(`  ${ev.id}: ${error.message}`);
      continue;
    }

    /*
     * O pagamento já gravado continua apontando para o dono antigo. Apagá-lo
     * seria reescrever histórico financeiro a partir de uma correção de
     * roteamento; marcá-lo é o que deixa a divergência visível para quem
     * conferir o faturamento do mês.
     */
    await supabaseService
      .from('payments')
      .update({ source: 'corrigido_por_oferta', updated_at: new Date().toISOString() })
      .eq('source_event_id', ev.id)
      .neq('product_id', certo);

    console.log(`  ${ev.id} -> ${nome.get(certo)}`);

    if (reprocessa) {
      try {
        await processarEvento(ev.id);
        console.log('    reprocessado');
      } catch (e) {
        console.error(`    falha ao reprocessar: ${e instanceof Error ? e.message : e}`);
      }
    }
  }

  console.log(`\n${corrigir.length} evento(s) corrigido(s).`);
}

main().catch((e) => {
  console.error(e);
  process.exit(1);
});
