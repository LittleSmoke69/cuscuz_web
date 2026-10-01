#!/usr/bin/env bash
#
# Roda NA VPS, recebido por stdin pelo workflow de deploy.
#
# Não escreve .env, não recebe segredo por argumento e não ecoa variável de
# ambiente. O .env da máquina tem só SECRETS_PROVIDER e o token do cofre, foi
# colocado à mão uma vez e nenhum deploy o toca.

set -euo pipefail

APP_ROOT="${CUSCUZ_APP_ROOT:-$HOME/cuscuz}"
BRANCH="${CUSCUZ_BRANCH:-main}"

log() { printf '%s %s\n' "$(date '+%Y-%m-%dT%H:%M:%S%z')" "$*"; }

if [ ! -d "$APP_ROOT/.git" ]; then
  log "ERRO: $APP_ROOT não é um clone git. Faça o clone inicial à mão."
  exit 1
fi

cd "$APP_ROOT"

# Guarda a revisão atual ANTES de puxar: é o que permite voltar sem depender
# de o histórico remoto continuar igual.
PREVIOUS="$(git rev-parse HEAD)"
log "revisão atual: $PREVIOUS"

git fetch --prune origin "$BRANCH"
git reset --hard "origin/$BRANCH"
log "atualizado para: $(git rev-parse HEAD)"

if [ ! -f .env ]; then
  log "ERRO: .env ausente em $APP_ROOT. Ele guarda SECRETS_PROVIDER e o token do cofre."
  log "       Crie-o à mão uma vez; o deploy nunca o escreve."
  exit 1
fi

log "subindo o container…"
docker compose up -d --build

# Espera a sonda responder. Ela é pública e não toca o banco, então 503 aqui
# significa de verdade que o processo não subiu ou o cofre não respondeu.
log "aguardando /api/health…"
for i in $(seq 1 20); do
  if curl -fsS --max-time 5 http://127.0.0.1:3020/api/health | grep -q '"ok":true'; then
    log "saudável na tentativa $i."
    docker image prune -f >/dev/null 2>&1 || true
    exit 0
  fi
  sleep 5
done

log "não respondeu em 100s. Últimas linhas do log:"
docker compose logs --tail 60 cuscuz_app || true

log "voltando para $PREVIOUS"
git reset --hard "$PREVIOUS"
docker compose up -d --build
exit 1
