/**
 * Classes do shell — mesma gramática visual do zapturbomaxweb e do zapflows,
 * com o acento trocado para o âmbar da Cuscuz. Terceira instância de um
 * padrão já estabelecido na casa, não um sistema novo.
 */

export const shellPageTitle =
  'text-3xl font-bold uppercase tracking-tight text-gray-900 dark:text-white';

export const shellPageSubtitle =
  'mt-2 flex flex-wrap items-center gap-2 text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-[var(--shell-subtext)]';

export const shellSectionLabel =
  'text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-[var(--shell-kpi-label)]';

export const shellPanel =
  'rounded-xl border border-gray-200 bg-white p-6 shadow-md dark:border-[var(--shell-elevated-border)] dark:bg-[var(--shell-elevated)] dark:shadow-[0_8px_16px_rgba(0,0,0,0.2)]';

export const shellPanelSm =
  'rounded-xl border border-gray-200 bg-white p-4 shadow-md dark:border-[var(--shell-elevated-border)] dark:bg-[var(--shell-elevated)] dark:shadow-[0_8px_16px_rgba(0,0,0,0.2)]';

export const shellListFrame =
  'overflow-hidden rounded-xl border border-gray-200 bg-white shadow-md dark:border-[var(--shell-elevated-border)] dark:bg-[var(--shell-main)] dark:shadow-[0_8px_16px_rgba(0,0,0,0.2)]';

export const shellTabActive =
  'text-cz-accent-text dark:text-cz-accent border-b-2 border-cz-accent bg-cz-accent/5 dark:bg-cz-accent/10';

export const shellTabInactive =
  'text-gray-600 dark:text-[var(--shell-subtext)] hover:text-gray-800 dark:hover:text-white hover:bg-gray-50 dark:hover:bg-white/5';

/**
 * Botão primário: gradiente âmbar com texto quase preto.
 * `text-cz-on-accent`, não `text-white` — branco sobre âmbar fica em ~1.8:1
 * e é ilegível para muita gente.
 */
export const shellPrimaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg bg-[image:var(--cz-gradient)] px-4 py-2.5 text-xs font-semibold uppercase tracking-wide text-cz-on-accent shadow-[0_4px_14px_rgba(240,165,0,0.3)] transition hover:opacity-95 disabled:cursor-not-allowed disabled:opacity-50';

export const shellSecondaryButton =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-gray-300 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-gray-600 transition hover:bg-gray-50 dark:border-[var(--shell-elevated-border)] dark:text-[var(--shell-subtext)] dark:hover:bg-[var(--shell-elevated)] disabled:cursor-not-allowed disabled:opacity-50';

export const shellDangerButton =
  'inline-flex items-center justify-center gap-2 rounded-lg border border-red-300 px-4 py-2.5 text-xs font-medium uppercase tracking-wide text-red-600 transition hover:bg-red-50 dark:border-red-900/50 dark:text-red-400 dark:hover:bg-red-950/30';

export const shellInput =
  'w-full rounded-lg border border-[var(--input-border)] bg-[var(--input-bg)] px-3.5 py-2.5 text-sm text-foreground placeholder:text-muted-foreground transition focus:border-cz-accent focus:outline-none focus:ring-2 focus:ring-cz-accent/25';

export const shellLabel =
  'mb-1.5 block text-xs font-semibold uppercase tracking-wider text-gray-500 dark:text-[var(--shell-kpi-label)]';

export const shellModalBackdrop = 'fixed inset-0 z-[100] flex bg-black/50 backdrop-blur-sm';

export const shellModalPanel =
  'border border-gray-200 bg-white shadow-2xl dark:border-[var(--shell-elevated-border)] dark:bg-[var(--shell-elevated)] dark:shadow-[0_20px_50px_rgba(0,0,0,0.5)]';
