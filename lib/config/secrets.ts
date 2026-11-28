/**
 * Carregamento de segredos a partir de um cofre externo.
 *
 * Portado do zapflows. `env` é aceito em produção só quando declarado
 * explicitamente, como solução provisória até o cofre externo entrar: o Cuscuz
 * guarda as credenciais dos três SaaS, e um `.env` na VPS com tudo dentro é o
 * arquivo mais valioso da máquina. O boot avisa no log enquanto for assim.
 *
 * O que fica no ambiente é só o endereço e o token do próprio cofre — um
 * segredo em vez de todos, e rotacionável sem tocar na aplicação.
 *
 * O Next chama `register()` de `instrumentation.ts` UMA vez e só libera o
 * servidor depois que ela termina, então o cache já está quente no primeiro
 * request e `getSecret()` pode ser síncrono.
 */

export type SecretsProvider = 'doppler' | 'vault' | 'aws' | 'env';

/**
 * Segredos que a aplicação exige para subir.
 *
 * `CREDENTIALS_MASTER_KEY` é a KEK que cifra as credenciais dos produtos em
 * `vault_app.product_credentials`. Ela mora AQUI e nunca no banco: um dump do
 * Postgres sem o cofre não decifra nada, e um cofre sem o banco não tem nada
 * para decifrar.
 *
 * `VAULT_DATABASE_URL` é a conexão Postgres direta do próprio banco do Cuscuz.
 * O cofre não passa pelo PostgREST de propósito — ver lib/vault/pg.ts.
 */
const REQUIRED = [
  'SUPABASE_URL',
  'SUPABASE_SERVICE_ROLE_KEY',
  'JWT_SECRET',
  'CREDENTIALS_MASTER_KEY',
  'VAULT_DATABASE_URL',
] as const;

/** Opcionais: ausência desliga a funcionalidade, não derruba o app. */
const OPTIONAL = [
  /** Chave anterior, durante a rotação da KEK. decrypt() tenta a atual e depois esta. */
  'CREDENTIALS_MASTER_KEY_PREV',
  'APP_URL',
  'CRON_SECRET',
  /*
   * Chave privada Ed25519 (PKCS#8, PEM ou DER em base64) que assina a licença
   * dos apps desktop hospedados (WaDefender). A pública vai embutida no app.
   * Ausente = o login desses apps responde 503; nada mais é afetado.
   */
  'DESKTOP_LICENSE_PRIVATE_KEY',
  /*
   * UM token para TODOS os gateways.
   *
   * Um segredo por gateway seria trabalho repetido a cada integração nova — e
   * não compraria segurança: o produto de cada evento já é descoberto pelo
   * payload, então quem tivesse qualquer um dos tokens poderia forjar evento
   * para qualquer produto. O que protege contra corpo forjado é a assinatura
   * HMAC, que continua sendo por gateway e amarrada ao conteúdo.
   */
  'WEBHOOK_TOKEN',
  'SMTP_HOST',
  'SMTP_PORT',
  'SMTP_USER',
  'SMTP_PASS',
  'SMTP_FROM',
  'ALERT_TELEGRAM_TOKEN',
  'ALERT_TELEGRAM_CHAT_ID',
  'ALERT_EVOLUTION_URL',
  'ALERT_EVOLUTION_KEY',
  'ALERT_EVOLUTION_INSTANCE',
  'ALERT_WHATSAPP_TO',
  /*
   * Domínio próprio na frente do Storage, se houver.
   *
   * A URL assinada sai com o endereço do Supabase, e ela aparece no devtools de
   * quem assiste — não é credencial (o token vale um arquivo e expira), mas
   * expõe a infraestrutura. Com um vhost apontando para o storage, esta chave
   * troca a origem da URL assinada e o aluno só vê o domínio da casa.
   */
  'ACADEMY_MEDIA_BASE',
] as const;

export type SecretName = (typeof REQUIRED)[number] | (typeof OPTIONAL)[number];

/**
 * O cache vive em `globalThis`, não no escopo do módulo.
 *
 * Isto não é zelo: o Next 16 compila `instrumentation.ts` e as rotas em grafos
 * de módulo SEPARADOS — a própria mensagem de build lista "Instrumentation" e
 * "App Route" como rastros de import distintos. Com `let cache` no módulo,
 * cada grafo ganha a sua cópia: `register()` preenche a dele, a rota lê a
 * dela, que está vazia, e todo `getSecret()` estoura com "antes da
 * inicialização".
 *
 * Verificado: com o cache no escopo do módulo, `/api/health` respondia
 * `secrets_loaded: false` mesmo depois de `loadSecrets()` ter rodado.
 * `globalThis` é um por processo e resolve isso independentemente de quantas
 * instâncias do módulo o bundler criar.
 */
const CACHE_KEY = Symbol.for('cuscuz.secrets.cache');

interface SecretsStore {
  cache: Map<string, string> | null;
  loadedAt: number;
}

function store(): SecretsStore {
  const g = globalThis as unknown as Record<symbol, SecretsStore | undefined>;
  const existing = g[CACHE_KEY];
  if (existing) return existing;

  const created: SecretsStore = { cache: null, loadedAt: 0 };
  g[CACHE_KEY] = created;
  return created;
}

function resolveProvider(): SecretsProvider {
  const raw = (process.env.SECRETS_PROVIDER ?? '').trim().toLowerCase();

  if (raw === 'env') {
    // Provisório: permitido em produção enquanto o cofre externo não entra,
    // mas nunca por omissão — só declarado — e sempre com aviso no log.
    if (process.env.NODE_ENV === 'production') {
      console.warn(
        '[secrets] SECRETS_PROVIDER=env em produção: os segredos estão no ambiente do container. Migre para doppler, vault ou aws.',
      );
    }
    return 'env';
  }

  if (raw === 'doppler' || raw === 'vault' || raw === 'aws') return raw;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('SECRETS_PROVIDER não definido. Escolha doppler, vault ou aws.');
  }
  return 'env';
}

// ─── Provedores ─────────────────────────────────────────────────────────────

async function fromDoppler(): Promise<Record<string, string>> {
  const token = process.env.DOPPLER_TOKEN;
  if (!token) throw new Error('DOPPLER_TOKEN ausente.');

  const res = await fetch('https://api.doppler.com/v3/configs/config/secrets/download?format=json', {
    headers: { Authorization: `Bearer ${token}` },
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });

  if (!res.ok) throw new Error(`Doppler respondeu ${res.status}.`);
  return (await res.json()) as Record<string, string>;
}

async function fromVault(): Promise<Record<string, string>> {
  const addr = process.env.VAULT_ADDR;
  const token = process.env.VAULT_TOKEN;
  // Ex.: secret/data/cuscuz (KV v2 — repare no "data" no meio do caminho).
  const path = process.env.VAULT_SECRET_PATH;
  if (!addr || !token || !path) {
    throw new Error('VAULT_ADDR, VAULT_TOKEN e VAULT_SECRET_PATH são obrigatórios.');
  }

  const res = await fetch(`${addr.replace(/\/+$/, '')}/v1/${path.replace(/^\/+/, '')}`, {
    headers: { 'X-Vault-Token': token },
    signal: AbortSignal.timeout(10_000),
    cache: 'no-store',
  });

  if (!res.ok) throw new Error(`Vault respondeu ${res.status}.`);
  const body = (await res.json()) as { data?: { data?: Record<string, string> } };
  // KV v2 aninha em data.data; KV v1 devolve direto em data.
  return body.data?.data ?? (body.data as Record<string, string> | undefined) ?? {};
}

async function fromAws(): Promise<Record<string, string>> {
  const secretId = process.env.AWS_SECRET_ID;
  if (!secretId) throw new Error('AWS_SECRET_ID ausente.');

  // Resolvido em RUNTIME, via createRequire: o SDK da AWS é opcional, e um
  // `import()` — mesmo com o nome em variável — faz o bundler tentar resolver
  // o pacote na build e avisar que não achou.
  type AwsSdk = {
    SecretsManagerClient: new (config: unknown) => {
      send: (command: unknown) => Promise<{ SecretString?: string }>;
    };
    GetSecretValueCommand: new (input: unknown) => unknown;
  };

  const pkg = process.env.AWS_SECRETS_SDK_MODULE || '@aws-sdk/client-secrets-manager';

  let sdk: AwsSdk;
  try {
    const { createRequire } = await import('node:module');
    sdk = createRequire(import.meta.url)(pkg) as AwsSdk;
  } catch {
    throw new Error('SECRETS_PROVIDER=aws exige o pacote @aws-sdk/client-secrets-manager instalado.');
  }

  const client = new sdk.SecretsManagerClient({ region: process.env.AWS_REGION ?? 'us-east-1' });
  const result = await client.send(new sdk.GetSecretValueCommand({ SecretId: secretId }));
  if (!result.SecretString) throw new Error('Segredo da AWS veio vazio.');
  return JSON.parse(result.SecretString) as Record<string, string>;
}

function fromEnv(): Record<string, string> {
  const out: Record<string, string> = {};
  for (const name of [...REQUIRED, ...OPTIONAL]) {
    const value = process.env[name];
    if (value) out[name] = value;
  }
  return out;
}

async function fetchFromProvider(provider: SecretsProvider): Promise<Record<string, string>> {
  if (provider === 'doppler') return fromDoppler();
  if (provider === 'vault') return fromVault();
  if (provider === 'aws') return fromAws();
  return fromEnv();
}

// ─── API ────────────────────────────────────────────────────────────────────

/**
 * Busca os segredos e preenche o cache. Chamada por `instrumentation.ts`.
 *
 * Falha aqui derruba a inicialização de propósito: subir sem credencial só adia
 * o erro para o primeiro request, com uma mensagem muito pior.
 */
export async function loadSecrets({ retries = 3 } = {}): Promise<void> {
  const provider = resolveProvider();

  let lastError: unknown;
  for (let attempt = 1; attempt <= retries; attempt += 1) {
    try {
      const values = await fetchFromProvider(provider);
      const next = new Map<string, string>();
      for (const [key, value] of Object.entries(values)) {
        if (typeof value === 'string' && value.length > 0) next.set(key, value);
      }

      const missing = REQUIRED.filter((name) => !next.has(name));
      if (missing.length > 0) {
        throw new Error(`Segredos obrigatórios ausentes no cofre: ${missing.join(', ')}.`);
      }

      const s = store();
      s.cache = next;
      s.loadedAt = Date.now();
      console.info(`[secrets] ${next.size} segredos carregados de "${provider}".`);
      return;
    } catch (err) {
      lastError = err;
      if (attempt < retries) {
        // Backoff curto: 300ms, 900ms. Cofre fora do ar não melhora esperando
        // muito, e o supervisor reinicia o processo de qualquer forma.
        await new Promise((resolve) => setTimeout(resolve, 300 * 3 ** (attempt - 1)));
      }
    }
  }

  const detail = lastError instanceof Error ? lastError.message : String(lastError);
  throw new Error(`[secrets] falha ao carregar de "${provider}": ${detail}`);
}

/**
 * Lê um segredo já carregado.
 *
 * Síncrono porque o cache é preenchido antes do primeiro request. Se alguém
 * chamar isso antes da inicialização, o erro aponta para a causa em vez de
 * devolver `undefined` silencioso.
 */
export function getSecret(name: SecretName): string {
  const { cache } = store();
  if (!cache) {
    throw new Error(
      `[secrets] getSecret("${name}") antes da inicialização. loadSecrets() roda em instrumentation.ts.`,
    );
  }
  const value = cache.get(name);
  if (!value) throw new Error(`[secrets] "${name}" não está no cofre.`);
  return value;
}

export function getOptionalSecret(name: SecretName): string | undefined {
  return store().cache?.get(name);
}

/** Diagnóstico para o painel — nomes e idade, nunca valores. */
export function secretsStatus(): { loaded: boolean; count: number; ageSeconds: number } {
  const { cache, loadedAt } = store();
  return {
    loaded: cache !== null,
    count: cache?.size ?? 0,
    ageSeconds: loadedAt ? Math.round((Date.now() - loadedAt) / 1000) : 0,
  };
}
