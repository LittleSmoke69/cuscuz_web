import { secretsStatus } from '@/lib/config/secrets';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

/**
 * GET /api/health — sonda do container e do nginx.
 *
 * Pública e deliberadamente burra: não toca o banco e não diz nada além de
 * "o processo subiu e os segredos carregaram". Healthcheck que consulta o
 * banco transforma uma lentidão do Postgres em reinício em laço do container,
 * que é o jeito mais rápido de transformar um problema pequeno em queda.
 *
 * `count` é quantos segredos vieram do cofre, nunca quais nem seus valores.
 */
export function GET() {
  const secrets = secretsStatus();

  return Response.json(
    {
      ok: secrets.loaded,
      service: 'cuscuz',
      secrets_loaded: secrets.loaded,
      secrets_count: secrets.count,
      uptime_seconds: Math.round(process.uptime()),
    },
    { status: secrets.loaded ? 200 : 503 },
  );
}
