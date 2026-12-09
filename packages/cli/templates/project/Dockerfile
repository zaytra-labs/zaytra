# syntax=docker/dockerfile:1.7

# Project image: the platform from the `zaytra` package and the project build from `.zaytra/build/`.
# Built by `zaytra build --image`; `ZAYTRA_CONFIG` selects the configuration from which
# the image supergraph is composed.
ARG NODE_IMAGE=node:22-bookworm-slim

FROM ${NODE_IMAGE} AS base
WORKDIR /app
ENV CI=1 \
    NEXT_TELEMETRY_DISABLED=1

FROM base AS dependencies
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --no-audit; else npm install --no-audit; fi

FROM dependencies AS build
ARG ZAYTRA_CONFIG=zaytra.yml
COPY . .
RUN npx zaytra codegen \
    && npx zaytra build \
    && npx zaytra admin build \
    && npx zaytra schema build --config "${ZAYTRA_CONFIG}"

# Production dependencies are installed separately from the build tree.
FROM base AS production-dependencies
COPY package.json package-lock.json* ./
RUN if [ -f package-lock.json ]; then npm ci --omit=dev --no-audit; else npm install --omit=dev --no-audit; fi

FROM base AS runtime
ARG ZAYTRA_CONFIG=zaytra.yml
ENV NODE_ENV=production \
    CONFIG_FILE=${ZAYTRA_CONFIG}

COPY --from=production-dependencies /app/node_modules ./node_modules
COPY --from=build /app/.zaytra/build ./.zaytra/build
COPY package.json zaytra*.yml ./
COPY deploy/ ./deploy/

# The code belongs to root; Next.js writes only to its own disk cache.
RUN mkdir -p node_modules/zaytra/dist/admin-shell/.next/cache \
    && chown node:node node_modules/zaytra/dist/admin-shell/.next/cache

USER node
EXPOSE 8080
STOPSIGNAL SIGTERM

# The process mode is set by ZAYTRA_MODE (all, backend, gateways, admin, edge).
CMD ["node", "node_modules/zaytra/dist/bin/runtime.js"]
