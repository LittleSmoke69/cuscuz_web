/**
 * Monta a matriz de arquitetura dos SaaS.
 *
 * O conceito: produtos nas colunas, DIMENSÕES DO SISTEMA nas linhas. Lido na
 * horizontal, cada linha responde "como cada produto resolve isto?" — que é a
 * pergunta de arquitetura. Lido na vertical, cada coluna é o retrato de um
 * produto.
 *
 * Cada célula carrega de onde o dado veio, e isso é central:
 *
 *   descoberto — veio do /health na última sondagem. Muda sozinho.
 *   declarado  — fato de operação mantido à mão, que nenhuma API revela.
 *   medido     — contado no armazém do próprio Cuscuz.
 *
 * Sem essa marcação, a matriz viraria documentação: alguém leria "tem e-mail"
 * sem saber se isso foi verificado hoje ou escrito há seis meses.
 */

export type Origem = 'descoberto' | 'declarado' | 'medido';
export type Estado = 'ok' | 'parcial' | 'ausente' | 'alerta' | 'neutro';

export interface Celula {
  valor: string;
  estado: Estado;
  origem: Origem;
  detalhe?: string;
}

export interface Dimensao {
  chave: string;
  rotulo: string;
  grupo: 'Integração' | 'Faturamento' | 'Capacidades do produto' | 'Volume espelhado';
  explicacao?: string;
  celulas: Record<string, Celula>;
}

export interface MatrizSaas {
  produtos: { slug: string; nome: string; base_url: string; ativo: boolean }[];
  dimensoes: Dimensao[];
  gerada_em: string;
}

interface Linha {
  slug: string;
  name: string;
  base_url: string;
  is_active: boolean;
  contract_version: number;
  capabilities_json: unknown;
  architecture_json: Record<string, unknown>;
  delivery_mode: string;
  expiry_semantics: string;
  endpoints: Record<string, { token_hint: string; total_events: number; last_event_at: string | null }>;
  ultima_saude: { ok: boolean; latency_ms: number | null; checked_at: string; error: string | null } | null;
  contas: number;
  eventos: number;
  pagamentos_pagos: number;
  receita_30d_cents: number;
  ultima_sync: string | null;
}

const MODO_ENTREGA: Record<string, { rotulo: string; estado: Estado }> = {
  off: { rotulo: 'desligado', estado: 'ausente' },
  shadow: { rotulo: 'sombra', estado: 'parcial' },
  replay_raw: { rotulo: 'reenvio bruto', estado: 'parcial' },
  apply: { rotulo: 'aplicando', estado: 'ok' },
};

function brl(centavos: number): string {
  return (centavos / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

function idade(iso: string | null): string {
  if (!iso) return 'nunca';
  const min = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (min < 1) return 'agora';
  if (min < 60) return `há ${min} min`;
  const h = Math.round(min / 60);
  if (h < 24) return `há ${h} h`;
  return `há ${Math.round(h / 24)} d`;
}

export function montarMatriz(linhas: Record<string, unknown>[]): MatrizSaas {
  const ps = linhas as unknown as Linha[];

  const dim = (
    chave: string,
    rotulo: string,
    grupo: Dimensao['grupo'],
    f: (p: Linha) => Celula,
    explicacao?: string,
  ): Dimensao => ({
    chave,
    rotulo,
    grupo,
    ...(explicacao ? { explicacao } : {}),
    celulas: Object.fromEntries(ps.map((p) => [p.slug, f(p)])),
  });

  const temCap = (p: Linha, c: string) =>
    Array.isArray(p.capabilities_json) && (p.capabilities_json as string[]).includes(c);

  const capacidade = (c: string, rotulo: string): Dimensao =>
    dim(c, rotulo, 'Capacidades do produto', (p) => ({
      valor: temCap(p, c) ? 'sim' : 'não',
      estado: temCap(p, c) ? 'ok' : 'ausente',
      origem: 'descoberto',
    }));

  const declarado = (campo: string): ((p: Linha) => string) => (p) =>
    String(p.architecture_json?.[campo] ?? '—');

  return {
    produtos: ps.map((p) => ({
      slug: p.slug,
      nome: p.name,
      base_url: p.base_url,
      ativo: p.is_active,
    })),
    gerada_em: new Date().toISOString(),
    dimensoes: [
      // ─── Integração ───
      dim(
        'contrato',
        'Versão do contrato',
        'Integração',
        (p) => ({
          valor: p.contract_version >= 1 ? `v${p.contract_version}` : 'não implementado',
          estado: p.contract_version >= 1 ? 'ok' : 'ausente',
          origem: 'descoberto',
        }),
        'v0 significa que o produto ainda não expõe /api/internal/cuscuz/v1.',
      ),
      dim(
        'saude',
        'Última sondagem',
        'Integração',
        (p) => {
          if (!p.ultima_saude) {
            return { valor: 'nunca sondado', estado: 'neutro', origem: 'descoberto' };
          }
          const s = p.ultima_saude;
          return {
            valor: s.ok ? `${idade(s.checked_at)} · ${s.latency_ms ?? '?'} ms` : 'falhou',
            estado: s.ok ? 'ok' : 'alerta',
            origem: 'descoberto',
            ...(s.error ? { detalhe: s.error } : {}),
          };
        },
        'O handshake roda de hora em hora e grava o que o produto respondeu.',
      ),
      dim('auth_s2s', 'Autenticação S2S', 'Integração', (p) => ({
        valor: p.contract_version >= 1 ? 'chave própria' : 'rota legada',
        estado: p.contract_version >= 1 ? 'ok' : 'parcial',
        origem: 'descoberto',
        detalhe:
          p.contract_version >= 1
            ? 'CUSCUZ_API_KEY exclusiva do par, rotacionável sozinha'
            : 'usa a chave compartilhada entre produtos',
      })),
      dim('banco', 'Banco', 'Integração', (p) => ({
        valor: declarado('banco')(p),
        estado: 'neutro',
        origem: 'declarado',
      })),
      dim('auth_usuario', 'Autenticação de usuário', 'Integração', (p) => ({
        valor: declarado('auth')(p),
        estado: 'neutro',
        origem: 'declarado',
      })),

      // ─── Faturamento ───
      dim('gateways', 'Gateways', 'Faturamento', (p) => {
        const g = Array.isArray(p.architecture_json?.gateways)
          ? (p.architecture_json.gateways as string[])
          : [];
        return {
          valor: g.length > 0 ? g.join(' + ') : 'nenhum',
          estado: g.length > 0 ? 'ok' : 'ausente',
          origem: 'declarado',
        };
      }),
      dim(
        'webhook',
        'Ingresso de webhook',
        'Faturamento',
        (p) => {
          const eps = Object.keys(p.endpoints ?? {});
          const m = MODO_ENTREGA[p.delivery_mode] ?? MODO_ENTREGA.off!;
          if (eps.length === 0) {
            return { valor: 'sem endereço gerado', estado: 'ausente', origem: 'medido' };
          }
          const total = Object.values(p.endpoints).reduce((a, e) => a + (e.total_events ?? 0), 0);
          return {
            valor: `${m.rotulo} · ${eps.join(', ')}`,
            estado: m.estado,
            origem: 'medido',
            detalhe: `${total} evento(s) recebido(s)`,
          };
        },
        'O corte vai desligado → sombra → reenvio bruto → aplicando, um produto por vez.',
      ),
      dim(
        'expiracao',
        'Expiração de assinatura',
        'Faturamento',
        (p) => ({
          valor: p.expiry_semantics === 'materialized' ? 'materializada' : 'calculada na leitura',
          estado: p.expiry_semantics === 'materialized' ? 'ok' : 'parcial',
          origem: 'descoberto',
          detalhe:
            p.expiry_semantics === 'materialized'
              ? 'existe job que escreve status = expired'
              : 'status fica "active" em conta vencida; comparar effective_active',
        }),
        'É o que impede a reconciliação de acusar divergência falsa.',
      ),

      // ─── Capacidades (descobertas) ───
      capacidade('export_users', 'Exporta usuários'),
      capacidade('export_payments', 'Exporta pagamentos'),
      capacidade('export_subscriptions', 'Exporta assinaturas'),
      capacidade('export_events', 'Exporta eventos'),

      // ─── Lacunas declaradas ───
      dim(
        'email',
        'Motor de e-mail',
        'Capacidades do produto',
        (p) => {
          const v = declarado('email')(p);
          return {
            valor: v === 'none' ? 'nenhum' : v,
            estado: v === 'none' ? 'ausente' : 'ok',
            origem: 'declarado',
            ...(v === 'none'
              ? { detalhe: 'sem recuperação de senha nem aviso ao cliente — alvo da fase 3' }
              : {}),
          };
        },
        'Centralizar isto no Cuscuz é a fase 3.',
      ),
      dim('cron', 'Agendador', 'Capacidades do produto', (p) => {
        const v = declarado('cron')(p);
        return {
          valor: v === 'none' ? 'nenhum' : v,
          estado: v === 'none' ? 'ausente' : 'ok',
          origem: 'declarado',
          ...(v === 'none' ? { detalhe: 'sem expiração, aviso ou cobrança automática' } : {}),
        };
      }),
      dim('desktop', 'Aplicativo desktop', 'Capacidades do produto', (p) => ({
        valor: p.architecture_json?.desktop ? 'sim' : 'não',
        estado: 'neutro',
        origem: 'declarado',
      })),

      // ─── Volume medido ───
      dim('contas', 'Contas espelhadas', 'Volume espelhado', (p) => ({
        valor: p.contas.toLocaleString('pt-BR'),
        estado: p.contas > 0 ? 'ok' : 'neutro',
        origem: 'medido',
      })),
      dim('eventos', 'Eventos no armazém', 'Volume espelhado', (p) => ({
        valor: p.eventos.toLocaleString('pt-BR'),
        estado: p.eventos > 0 ? 'ok' : 'neutro',
        origem: 'medido',
      })),
      dim(
        'receita',
        'Recebido (30 d)',
        'Volume espelhado',
        (p) => ({
          valor: brl(p.receita_30d_cents),
          estado: p.receita_30d_cents > 0 ? 'ok' : 'neutro',
          origem: 'medido',
          detalhe: `${p.pagamentos_pagos.toLocaleString('pt-BR')} pagamento(s) pago(s) no total`,
        }),
        'Só o que já foi espelhado. Não é o faturamento do produto — é o que o Cuscuz enxerga.',
      ),
      dim('ultima_sync', 'Última sincronização', 'Volume espelhado', (p) => ({
        valor: idade(p.ultima_sync),
        estado: p.ultima_sync ? 'ok' : 'ausente',
        origem: 'medido',
      })),
    ],
  };
}
