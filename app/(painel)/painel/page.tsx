import { shellPageSubtitle, shellPageTitle, shellPanel } from '@/lib/shellStyles';

/**
 * Visão geral — fase 0.
 *
 * Os números de verdade (MRR, assinantes, churn) entram na fase 1, quando o
 * espelho read-only dos três bancos estiver de pé. Até lá esta tela diz o que
 * existe e o que falta, em vez de mostrar zeros que seriam lidos como "o
 * negócio não faturou nada".
 */

const FASES = [
  {
    n: 0,
    titulo: 'Fundação',
    estado: 'em andamento' as const,
    itens: ['Login com senha + TOTP', 'Sessões revogáveis', 'Auditoria append-only', 'Cofre de credenciais'],
  },
  {
    n: 1,
    titulo: 'Espelho read-only',
    estado: 'planejada' as const,
    itens: ['Papel cuscuz_reader nos 3 bancos', 'Armazém de clientes e pagamentos', 'Snapshot diário de métricas'],
  },
  {
    n: 2,
    titulo: 'Webhook único',
    estado: 'planejada' as const,
    itens: ['Ingresso Cakto/Kiwify', 'Sombra → replay_raw → apply', 'Outbox com retry e DLQ'],
  },
  {
    n: 3,
    titulo: 'Central de e-mail',
    estado: 'planejada' as const,
    itens: ['Recuperação de senha no GLeads e ZapFlows', 'Boas-vindas com senha real', 'Supressão e bounce'],
  },
];

const ESTADO_CLASSE = {
  'em andamento': 'bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent',
  planejada: 'bg-surface-hover text-muted-foreground',
} as const;

export default function PainelPage() {
  return (
    <div className="mx-auto max-w-5xl px-6 py-10">
      <header>
        <h1 className={shellPageTitle}>Visão geral</h1>
        <p className={shellPageSubtitle}>
          <span>Cuscuz Com Marketing</span>
          <span aria-hidden>·</span>
          <span>3 produtos geridos</span>
        </p>
      </header>

      <div className={`${shellPanel} mt-8`}>
        <h2 className="text-sm font-semibold">Ainda não há métricas consolidadas</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted">
          Faturamento, assinantes e churn aparecem aqui quando a fase 1 entrar. Eles dependem do
          espelho de leitura dos três bancos — e o histórico de assinatura, que nenhum dos produtos
          guarda hoje, só começa a existir a partir do primeiro dia em que o snapshot diário rodar.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted">
          O período anterior a isso vai aparecer como <strong>sem dados</strong>, nunca estimado: os
          três SaaS sobrescrevem a assinatura a cada mudança de plano e o ZapTurboMax não guarda
          preço nenhum, então não existe número correto a recuperar.
        </p>
      </div>

      <section className="mt-10">
        <h2 className="text-sm font-semibold uppercase tracking-wider text-muted-foreground">
          Andamento
        </h2>

        <ol className="mt-4 space-y-3">
          {FASES.map((fase) => (
            <li
              key={fase.n}
              className="rounded-xl border border-[var(--card-border)] bg-[var(--card-bg)] p-5"
            >
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-mono text-xs text-muted-foreground">
                  F{fase.n}
                </span>
                <h3 className="text-base font-semibold">{fase.titulo}</h3>
                <span
                  className={`rounded-full px-2.5 py-1 text-[10px] font-semibold uppercase tracking-wider ${ESTADO_CLASSE[fase.estado]}`}
                >
                  {fase.estado}
                </span>
              </div>
              <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm text-muted">
                {fase.itens.map((item) => (
                  <li key={item}>{item}</li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </section>
    </div>
  );
}
