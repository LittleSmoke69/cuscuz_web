#!/usr/bin/env bash
#
# Procura os segredos REAIS do .env dentro do que é servido ao navegador.
#
# É a verificação que nenhuma leitura de código substitui: um `NEXT_PUBLIC_`
# acidental, ou um segredo usado em componente de cliente, vira literal no
# bundle — e aí está no devtools de qualquer visitante.
#
#   npm run build && bash scripts/varre-bundle.sh
set -u
cd "$(dirname "$0")/.."

[ -d .next/static ] || { echo "Rode 'npm run build' antes."; exit 1; }
[ -f .env ] || { echo ".env não encontrado."; exit 1; }

falhas=0
while IFS='=' read -r nome valor; do
  case "$nome" in ''|\#*) continue ;; esac
  valor="${valor%\"}"; valor="${valor#\"}"
  # Valor curto não serve: daria falso positivo com qualquer trecho de código.
  [ ${#valor} -lt 16 ] && continue

  achados=$(grep -rlF "$valor" .next/static 2>/dev/null | wc -l | tr -d ' ')
  if [ "$achados" != "0" ]; then
    echo "✗ $nome aparece em $achados arquivo(s) do BUNDLE DO CLIENTE"
    grep -rlF "$valor" .next/static 2>/dev/null | sed 's/^/     /'
    falhas=$((falhas + 1))
  else
    printf '✓ %-28s não aparece no bundle do cliente\n' "$nome"
  fi
done < .env

echo
if [ "$falhas" -eq 0 ]; then echo "Nenhum segredo vaza para o navegador."; exit 0; fi
echo "$falhas segredo(s) VAZANDO."; exit 1
