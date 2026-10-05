/**
 * Matriz única de permissões.
 *
 * As rotas conferem CAPACIDADE, nunca papel. O `lib/middleware/permissions.ts`
 * do ZapTurboMax mostra para onde vai o caminho oposto: seis predicados
 * (`isPlatformAdmin`, `hasFullAdminAccess`, `requireAdmin`, `requireSuperAdmin`,
 * `requireAdminOrSuporte`, `hasSidebarPermission`) que foram nascendo conforme
 * cada rota precisou de um recorte um pouco diferente, e hoje ninguém consegue
 * responder de cabeça quem enxerga o quê.
 *
 * Com uma tabela, a resposta é ler esta constante.
 */

export const CAPABILITIES = [
  'dashboard.read',
  /** Lista de clientes e contas. Sem PII completa. */
  'customer.read',
  /** E-mail e telefone sem máscara. Separado de propósito: ver `readonly`. */
  'customer.pii',
  /** Ativar/desativar, trocar plano, resetar senha, ajustar cota — via conector. */
  'customer.write',
  'billing.read',
  'email.read',
  /** Reenviar, marcar bounce, suprimir endereço. */
  'email.write',
  'product.read',
  /** CRUD do registro de produtos. */
  'product.write',
  /** Gravar/rotacionar credencial de produto. Nunca inclui LER em claro. */
  'credential.write',
  /** Outbox, DLQ, entregas falhas. */
  'ops.read',
  /** Reprocessar, descartar. */
  'ops.write',
  'audit.read',
  /** Usuários do Cuscuz, papéis, allowlist de IP. */
  'users.manage',
  /** Forçar uma rodada de sincronização. Leitura pesada, mas não muda produto. */
  'sync.trigger',
  /** Ver o acervo da Academy. */
  'academy.read',
  /** Criar, editar, publicar aula e decidir em que SaaS ela aparece. */
  'academy.write',
] as const;

export type Capability = (typeof CAPABILITIES)[number];

export type CuscuzRole = 'owner' | 'staff' | 'analyst' | 'readonly';

const READ_ONLY_SET: readonly Capability[] = ['dashboard.read', 'product.read'];

const ANALYST_SET: readonly Capability[] = [
  ...READ_ONLY_SET,
  'academy.read',
  'customer.read',
  'customer.pii',
  'billing.read',
  'email.read',
  'ops.read',
  'audit.read',
  'sync.trigger',
];

const STAFF_SET: readonly Capability[] = [
  ...ANALYST_SET,
  'customer.write',
  'email.write',
  'ops.write',
  /*
   * Publicar aula é trabalho de conteúdo, não de credencial: `staff` faz sem
   * nunca poder trocar a chave de um produto. Quem produz o curso não deveria
   * precisar do papel que derruba a integração.
   */
  'academy.write',
];

/**
 * `owner` é o único que escreve credencial e mexe em usuários.
 *
 * A separação importa porque `staff` já consegue fazer o trabalho do dia a dia
 * (atender cliente, reprocessar entrega, reenviar e-mail) sem nunca poder
 * trocar a chave de um produto — que é a ação que, se mal usada, derruba a
 * integração inteira e é difícil de desfazer.
 */
const OWNER_SET: readonly Capability[] = [...STAFF_SET, 'product.write', 'credential.write', 'users.manage'];

const MATRIX: Record<CuscuzRole, readonly Capability[]> = {
  owner: OWNER_SET,
  staff: STAFF_SET,
  analyst: ANALYST_SET,
  readonly: READ_ONLY_SET,
};

export function capabilitiesFor(role: CuscuzRole): readonly Capability[] {
  return MATRIX[role];
}

export function hasCapability(role: CuscuzRole, capability: Capability): boolean {
  return MATRIX[role].includes(capability);
}

/**
 * Papéis que são OBRIGADOS a usar TOTP.
 *
 * Vazio por enquanto: a verificação em duas etapas é opt-in, ligada por cada
 * um em /painel/perfil. Quem liga passa a ser desafiado no login; quem não
 * liga entra só com a senha.
 *
 * Para tornar obrigatório depois, basta repor `['owner', 'staff']` aqui — o
 * resto do fluxo já está escrito para isso: `resolveAccess` recusa a sessão de
 * quem deve ter TOTP e ainda não cadastrou, e a tela de login cai sozinha no
 * passo de matrícula. Nada além desta linha muda.
 *
 * Enquanto estiver vazio, vale ter em conta o que isso significa: a senha
 * costuma ser o único fator de quem entra num painel que guarda as
 * credenciais dos três SaaS.
 */
export const MFA_REQUIRED_ROLES: readonly CuscuzRole[] = [];

export function requiresMfa(role: CuscuzRole): boolean {
  return MFA_REQUIRED_ROLES.includes(role);
}

/**
 * Capacidades que só valem de um IP na allowlist.
 *
 * O login de propósito NÃO está aqui: allowlist no login tranca o dono fora
 * pela rede móvel exatamente quando ele precisa do painel, e a recuperação
 * (SSH na VPS, editar o banco) é mais perigosa que o ataque que isso evitaria.
 * Senha + TOTP já guardam a entrada; a allowlist guarda o que faz estrago.
 */
export const IP_RESTRICTED_CAPABILITIES: readonly Capability[] = [
  'credential.write',
  'product.write',
  'users.manage',
  'customer.write',
  'ops.write',
];

export function isIpRestricted(capability: Capability): boolean {
  return IP_RESTRICTED_CAPABILITIES.includes(capability);
}
