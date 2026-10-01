/**
 * Roda UMA vez por instância do servidor, antes de qualquer request ser
 * atendido. É onde os segredos saem do cofre e entram em memória — depois
 * disso, `getSecret()` pode ser síncrono em todo o resto do app.
 */
export async function register() {
  // Só no runtime Node: o Edge não alcança o cofre nem precisa dos segredos.
  if (process.env.NEXT_RUNTIME !== 'nodejs') return;

  // Durante `next build` não se busca segredo. A build roda no CI e na imagem
  // Docker, onde não há cofre — e exigir credencial para compilar é
  // exatamente o acoplamento que esta camada existe para evitar.
  if (process.env.NEXT_PHASE === 'phase-production-build') return;

  const { loadSecrets } = await import('@/lib/config/secrets');
  await loadSecrets();

  // Valida a KEK na inicialização, não no primeiro acesso ao cofre. Uma chave
  // mal formatada tem que derrubar o boot: descobrir isso no meio de um
  // webhook de pagamento é tarde demais.
  const { assertMasterKey } = await import('@/lib/vault/aead');
  assertMasterKey();
}
