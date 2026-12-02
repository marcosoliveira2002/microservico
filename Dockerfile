# syntax=docker/dockerfile:1.7
#
# Alvos (targets):
#   development → hot reload (docker compose watch)
#   migrator    → executa `prisma migrate deploy` (job/initContainer)
#   production  → imagem final mínima, sem npm, usuário não-root, código somente leitura
#
ARG NODE_VERSION=24.23.0

# ---------------------------------------------------------------------------
FROM node:${NODE_VERSION}-alpine AS base
# openssl: exigido pelo schema-engine do Prisma (migrate) | tini: init para sinais (PID 1)
RUN apk add --no-cache openssl tini \
 && apk upgrade --no-cache
WORKDIR /app
ENV NPM_CONFIG_UPDATE_NOTIFIER=false \
    NPM_CONFIG_FUND=false \
    NPM_CONFIG_AUDIT=false \
    CHECKPOINT_DISABLE=1

# ---------------------------------------------------------------------------
FROM base AS deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci

# ---------------------------------------------------------------------------
FROM deps AS development
ENV NODE_ENV=development
COPY . .
RUN npx prisma generate \
 && chown -R node:node /app
USER node
EXPOSE 50051 9229
CMD ["npm", "run", "start:dev"]

# ---------------------------------------------------------------------------
FROM deps AS build
COPY . .
RUN npx prisma generate \
 && npm run build

# ---------------------------------------------------------------------------
# Somente dependências de produção. `--omit=optional/peer` evita levar o Prisma CLI,
# TypeScript etc. (peers opcionais do @prisma/client) e `--ignore-scripts`
# impede a execução de scripts de instalação de terceiros na imagem final.
FROM base AS prod-deps
COPY package.json package-lock.json ./
RUN --mount=type=cache,target=/root/.npm npm ci --omit=dev --omit=optional --omit=peer --ignore-scripts

# ---------------------------------------------------------------------------
FROM deps AS migrator
ENV NODE_ENV=production
COPY prisma ./prisma
COPY prisma.config.ts ./
USER node
CMD ["npx", "prisma", "migrate", "deploy"]

# ---------------------------------------------------------------------------
FROM base AS production
ENV NODE_ENV=production \
    NODE_OPTIONS="--enable-source-maps --disable-proto=delete"

# Remove gerenciadores de pacote e headers da imagem final (reduz superfície de ataque).
RUN rm -rf /usr/local/lib/node_modules/npm /usr/local/lib/node_modules/corepack \
           /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
           /opt/yarn* /usr/local/bin/yarn /usr/local/bin/yarnpkg \
           /usr/local/include /usr/local/share/doc /usr/local/share/man

# Arquivos pertencem ao root e são somente leitura para o usuário da aplicação.
COPY --from=prod-deps /app/package.json ./package.json
COPY --from=prod-deps /app/node_modules ./node_modules
COPY --from=build /app/dist ./dist
COPY --from=build /app/proto ./proto

USER node
EXPOSE 50051

HEALTHCHECK --interval=15s --timeout=5s --start-period=20s --retries=3 \
  CMD ["node", "dist/healthcheck.js"]

ENTRYPOINT ["/sbin/tini", "--"]
CMD ["node", "dist/main.js"]
