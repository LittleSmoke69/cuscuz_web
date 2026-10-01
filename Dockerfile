# syntax=docker/dockerfile:1

# Multi-stage, mesmo formato do zapturbomaxweb e do gleads_web.
FROM node:20-alpine AS deps
WORKDIR /app
COPY package.json package-lock.json* ./
RUN --mount=type=cache,target=/root/.npm npm ci

FROM node:20-alpine AS builder
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .

# A build NÃO recebe segredo nenhum.
#
# O gleads_web escreve o .env na VPS por heredoc a partir dos secrets do
# GitHub — o conteúdo fica visível em `ps` durante a escrita e depois em disco,
# em claro. Aqui nada disso é necessário: `instrumentation.ts` busca tudo no
# cofre quando o processo sobe. Na build só existe o que é público.
#
# Isso também significa que `next build` não pode depender de credencial, daí
# os clients do Supabase e do Postgres serem criados preguiçosamente.
ENV NEXT_TELEMETRY_DISABLED=1
RUN --mount=type=cache,target=/app/.next/cache npm run build

FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1
ENV PORT=3000
ENV HOSTNAME=0.0.0.0

RUN addgroup -g 1001 -S nodejs && adduser -S nextjs -u 1001

COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static
COPY --from=builder --chown=nextjs:nodejs /app/public ./public

USER nextjs
EXPOSE 3000

# Sem healthcheck batendo em rota autenticada: ela responderia 401 e o
# container seria reiniciado em laço. /api/health é público e não toca o banco.
HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"

CMD ["node", "server.js"]
