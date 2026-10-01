import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  // SDK opcional, carregado por require() só quando SECRETS_PROVIDER=aws.
  // Marcado como externo para o bundler não tentar resolvê-lo na build de
  // quem usa Doppler ou Vault e não o tem instalado.
  // `pg` é externo porque o cofre fala com o Postgres por conexão direta,
  // fora do PostgREST — ver lib/vault/pg.ts.
  serverExternalPackages: ['@aws-sdk/client-secrets-manager', 'pg'],
  reactStrictMode: true,
  output: 'standalone',

  // Deliberadamente SEM `typescript.ignoreBuildErrors`. O zapturbomax tem essa
  // escotilha ligada, e é por isso que uma rota com erro de tipo chega em
  // produção por lá. Aqui o build quebra.
};

export default nextConfig;
