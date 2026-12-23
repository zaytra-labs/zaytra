# syntax=docker/dockerfile:1.7

# Update the digest together with Node.js 22 / Debian Bookworm security updates.
ARG NODE_IMAGE=node:22-bookworm-slim@sha256:c88745c2d38bc82ba20d2bdfdb18423b1d2b8968dbcfc6dbae140044ed14b31e

# The CLI ships esbuild. Rebuild the locked release with a patched Go standard library.
FROM golang:1.26.12-bookworm@sha256:d82c8c8dab5c865232fec0667bc1d1e7796800739ec1cac0c9ba88dd744adeb0 AS esbuild
RUN CGO_ENABLED=0 go install -trimpath github.com/evanw/esbuild/cmd/esbuild@v0.24.2

FROM ${NODE_IMAGE} AS base
WORKDIR /app

ENV CI=1 \
    NEXT_TELEMETRY_DISABLED=1 \
    YARN_ENABLE_IMMUTABLE_INSTALLS=true \
    ONNXRUNTIME_NODE_INSTALL=skip

FROM base AS toolchain
RUN apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates g++ git make python3 \
    && rm -rf /var/lib/apt/lists/* \
    && corepack enable

# Source changes do not invalidate the dependency install. Keep the paths of the
# workspace manifests, including the DBOS packages (packages/dbos/*) and the Admin portal packages.
FROM base AS manifests
RUN --mount=type=bind,source=.,target=/source,ro <<'SH'
set -eu
mkdir /manifests
cd /source
find packages services apps infra/federation \
    -name package.json -exec cp --parents '{}' /manifests/ \;
SH

FROM toolchain AS dependency-inputs
COPY package.json yarn.lock .yarnrc.yml ./
COPY .yarn/releases/ ./.yarn/releases/
COPY .yarn/patches/ ./.yarn/patches/
COPY --from=manifests /manifests/ ./

FROM dependency-inputs AS dependencies
RUN --mount=type=cache,id=zaytra-runtime-yarn,target=/app/.yarn/cache,sharing=locked \
    yarn install --immutable

# Admin is a separate Yarn project with its own lockfile.
FROM dependencies AS admin-dependencies
COPY admin/package.json admin/yarn.lock ./admin/
RUN --mount=type=cache,id=zaytra-runtime-admin-yarn,target=/app/admin/.yarn/cache,sharing=locked \
    yarn --cwd admin install --immutable

FROM dependencies AS backend-build
COPY --from=admin-dependencies /app/admin/node_modules/ ./admin/node_modules/
COPY tsconfig.json zaytra.yml ./
COPY packages/ ./packages/
COPY services/ ./services/
COPY apps/ ./apps/
COPY infra/federation/ ./infra/federation/
COPY deploy/runtime/ ./deploy/runtime/
COPY deploy/framework/ ./deploy/framework/
COPY specs/ ./specs/
COPY admin/ ./admin/
COPY LICENSE ./
RUN yarn zaytra build --no-typecheck --no-prettier --no-eslint
# The platform in the image runs from the built `zaytra` package, as it does for a customer: the
# package build includes the admin shell (Next standalone in dist/admin-shell).
RUN ZAYTRA_SKIP_BUILD_CHECKS=1 yarn workspace zaytra build --no-types
# The packages builder skips @zaytra/cli: it has no exports and no src/index.ts.
RUN yarn workspace @zaytra/cli build
RUN yarn zaytra schema build --config deploy/runtime/config.yaml

# Production dependencies are installed separately, without the build dependency tree.
FROM base AS production-dependencies
COPY --from=dependency-inputs /app/ ./
# Compilers are needed only to install native dependencies and are removed in the same layer.
RUN --mount=type=cache,id=zaytra-runtime-yarn,target=/app/.yarn/cache,sharing=locked \
    --mount=type=bind,from=esbuild,source=/go/bin/esbuild,target=/tmp/esbuild,ro \
    apt-get update \
    && DEBIAN_FRONTEND=noninteractive apt-get upgrade -y --no-install-recommends \
    && apt-get install -y --no-install-recommends ca-certificates tini g++ git make python3 \
    && corepack enable \
    && yarn workspaces focus zaytra @zaytra/bootstrap-service @zaytra/cli @zaytra/federation --production \
    && test "$(/tmp/esbuild --version)" = "$(node -p "require('esbuild/package.json').version")" \
    && cp /tmp/esbuild "$(node -p "require.resolve('@esbuild/linux-' + process.arch + '/bin/esbuild')")" \
    && du -sh node_modules \
    && apt-get purge -y --auto-remove g++ git make python3 \
    && rm -rf /var/lib/apt/lists/* /root/.cache /root/.npm \
    && rm -rf .yarn/releases .yarn/patches .yarn/install-state.gz .yarn/build-state.yml \
    && rm -f yarn.lock .yarnrc.yml \
    && rm -rf /usr/local/lib/node_modules /opt/yarn-* \
    && rm -f /usr/local/bin/npm /usr/local/bin/npx /usr/local/bin/corepack \
        /usr/local/bin/yarn /usr/local/bin/yarnpkg /usr/local/bin/pnpm /usr/local/bin/pnpx

# Build only the backend artifacts. Dependencies are installed in a separate stage.
FROM base AS runtime-artifacts
RUN --mount=type=bind,from=backend-build,source=/app,target=/build,ro <<'SH'
set -eu
cd /build
mkdir -p /runtime/infra/federation /runtime/deploy/runtime
cp -a package.json .zaytra /runtime/
# The CLI needs the units' dist for migrations; the platform itself runs from packages/zaytra/dist.
find apps packages services \
    -type d -name node_modules -prune \
    -o -type d -name dist -prune \
    -exec cp -a --parents '{}' /runtime/ \; \
    -o -type f -name package.json \
    -exec cp -a --parents '{}' /runtime/ \;
cp -a infra/federation/package.json /runtime/infra/federation/
cp -a deploy/runtime/config.yaml /runtime/deploy/runtime/
cp -a packages/dbos/LICENSE /runtime/packages/dbos/
# A packaging error must fail the build rather than surface during deployment.
for artifact in \
    packages/zaytra/dist/bin/runtime.js \
    packages/zaytra/dist/bootstrap/main.js \
    packages/zaytra/dist/platform.json \
    packages/zaytra/dist/gateway/gateway-admin.config.js \
    packages/zaytra/dist/admin-shell/server.js \
    packages/zaytra/dist/dbos/cli.js \
    .zaytra/build/platform.json \
    packages/cli/dist/cli.js \
    .zaytra/build/supergraph-admin.graphql; do
    test -s "/runtime/$artifact" || { echo "Missing build artifact: $artifact" >&2; exit 1; }
done
SH

# Inherit the installed tree without another COPY of node_modules.
FROM production-dependencies AS runtime

ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    CONFIG_FILE=deploy/runtime/config.yaml

LABEL org.opencontainers.image.title="Zaytra runtime" \
    org.opencontainers.image.description="Zaytra services, federation gateways and Admin UI"

# The code is owned by root: the application process cannot overwrite it.
# The inherited tree keeps nested node_modules and workspace symlinks.
# The admin shell is part of the `zaytra` package dist; its dependencies (`next`, `react`) are
# dependencies of the package.
COPY --from=runtime-artifacts /runtime/ ./
# Next.js uses an on-disk cache for image optimization and revalidation.
RUN mkdir -p packages/zaytra/dist/admin-shell/.next/cache \
    && chown node:node packages/zaytra/dist/admin-shell/.next/cache

USER 1000:1000
EXPOSE 8080
STOPSIGNAL SIGTERM

# Readiness is configured by the orchestrator for the specific role and its health_port.
ENTRYPOINT ["/usr/bin/tini", "--"]
CMD ["node", "packages/zaytra/dist/bin/runtime.js"]
