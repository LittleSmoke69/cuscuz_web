/**
 * Classes do shell — a gramática visual da landing, aplicada ao painel.
 *
 * As três decisões que vieram do site e valem para toda tela:
 *
 *  1. **Título grande e leve, rótulo pequeno e espaçado.** A landing não grita
 *     em caixa alta: ela usa um headline de peso 400 com tracking negativo e,
 *     acima dele, um "eyebrow" minúsculo em maiúsculas espaçadas. É o mesmo par
 *     aqui — o que mudou foi o painel, que antes tinha título em bold uppercase
 *     competindo com o próprio conteúdo.
 *  2. **Amarelo em dose pequena.** Ele preenche botão primário, aba ativa e
 *     item de menu selecionado. Em mais que isso vira ruído e deixa de apontar.
 *  3. **Raio de 14px nos painéis e 12px nos controles**, como em `base.css`.
 */

export const shellPageTitle =
  'font-sans text-[clamp(26px,3vw,34px)] font-normal leading-[1.06] tracking-[-0.035em] text-foreground';

/** O "eyebrow" da landing: maiúsculas pequenas, bem espaçadas, apagadas. */
export const shellPageSubtitle =
  'mt-2.5 flex flex-wrap items-center gap-2 text-[11.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground';

export const shellSectionLabel =
  'text-[11.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground';

export const shellPanel =
  'rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-6 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none';

export const shellPanelSm =
  'rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] p-4 shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none';

export const shellListFrame =
  'overflow-hidden rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_1px_2px_rgba(3,13,36,0.06)] dark:shadow-none';

export const shellTabActive =
  'border-b-2 border-cz-accent bg-[var(--cz-accent-bg)] text-cz-accent-text dark:text-cz-accent';

export const shellTabInactive =
  'text-muted hover:bg-surface-hover hover:text-foreground';

/**
 * Botão primário: o `.btn--primary` da landing.
 *
 * Degradê amarelo com texto AZUL-NOITE, nunca branco — branco sobre amarelo
 * fica em ~1.4:1 e some. O leve subir no hover e o brilho embaixo são os mesmos
 * do site; é o detalhe que faz o painel parecer a continuação da home e não
 * outro produto.
 */
export const shellPrimaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl bg-[image:var(--cz-gradient)] px-5 py-2.5 text-[13px] font-semibold text-cz-on-accent shadow-[var(--cz-accent-glow)] transition hover:-translate-y-0.5 hover:shadow-[0_20px_44px_-12px_rgba(253,217,44,0.9)] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0';

/** `.btn--ghost`: vidro sobre o fundo, que acende em amarelo no hover. */
export const shellSecondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-[var(--input-border)] bg-black/[0.03] px-5 py-2.5 text-[13px] font-medium text-muted transition hover:border-[var(--cz-accent-border)] hover:bg-[var(--cz-accent-bg)] hover:text-foreground disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white/[0.045]';

export const shellDangerButton =
  'inline-flex items-center justify-center gap-2 rounded-xl border border-cz-danger/40 px-5 py-2.5 text-[13px] font-medium text-cz-danger transition hover:bg-cz-danger/10 disabled:cursor-not-allowed disabled:opacity-50';

export const shellInput =
  'w-full rounded-xl border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground transition focus:border-cz-accent focus:outline-none focus:ring-2 focus:ring-[var(--cz-accent-bg-hover)]';

export const shellLabel =
  'mb-1.5 block text-[11.5px] font-medium uppercase tracking-[0.14em] text-muted-foreground';

export const shellModalBackdrop = 'fixed inset-0 z-[100] flex bg-[#030d24]/70 backdrop-blur-sm';

export const shellModalPanel =
  'rounded-[14px] border border-[var(--card-border)] bg-[var(--card-bg)] shadow-[0_24px_60px_-20px_rgba(3,13,36,0.55)]';

/** Contêiner padrão das telas do painel. */
export const shellPage = 'mx-auto w-full max-w-[1280px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8';

/** Para telas de formulário, onde linha longa cansa a leitura. */
export const shellPageNarrow = 'mx-auto w-full max-w-4xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8';

/** E-mails: o editor de template precisa de largura para lista + editor + prévia. */
export const shellPageWide = 'mx-auto w-full max-w-[1600px] px-4 py-6 sm:px-6 lg:px-8 lg:py-8';
