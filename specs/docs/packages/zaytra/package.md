---
tags:
  - distribution
  - build
  - esbuild
  - api-extractor
---

# The `zaytra` package

`packages/zaytra` is the published platform package; `@zaytra/cli`
([[specs/docs/packages/zaytra/project-cli]]) is versioned independently, and this package depends on
its exact version. Customer applications install `@zaytra/auth` separately. Admin bundles its own
copy. The other workspaces are private. Distribution decisions are described in
[[specs/docs/adrs/framework-distribution]].

## Contents

| Subpath                                                        | Contents                                                             |
| -------------------------------------------------------------- | -------------------------------------------------------------------- |
| `zaytra/runtime`, `workflow`, `config`, `context`, `rbac`, ... | Re-exports of internal packages (`packages/zaytra/src/<subpath>.ts`) |
| `zaytra/limits`                                                | Organization limits and feature gates                                |
| `zaytra/dbos`                                                  | `@dbos-inc/dbos-sdk` and `@dbos-inc/drizzle-datasource`              |
| `zaytra/eslint`                                                | ESLint flat config with the `zaytra/explicit-inject` rule (D14)      |
| `zaytra/tsconfig`                                              | Base `tsconfig` for the customer project (`tsconfig/base.json`)      |
| bin `zaytra-runtime`                                           | Platform launcher (`src/bin/runtime.ts`)                             |
| bin `zaytra`                                                   | Runs `@zaytra/cli` for `npx zaytra create` (`src/bin/zaytra.ts`)     |
| `dist/admin-shell/`                                            | Built admin shell (Next standalone), not a subpath                   |

The public subpaths do not include the platform API from the separate `platform` entries:

- `@zaytra/service-runtime/platform` — `Platform*` decorators and `emitPlatformEvent`;
- `@zaytra/event-contracts/platform` — internal events, their owners and `PlatformEventType`;
- `@zaytra/service-config/platform` — the `platform.json` manifest and `PlatformServiceDeclaration`.

The public `ServiceDeclaration` accepts only public events in `auditedEvents` and
`triggerEventType`; platform services declare `PlatformServiceDeclaration`. The monorepo builds the
`.d.ts` of each entry separately, so the structural types of the package root (`PublicEventMap`,
`ServiceDeclaration`) are copied into `dist/platform.d.ts`. This is safe as long as platform code
does not extend them via augmentation; the `platform` entries are not included in the `zaytra`
package.

## Build

```bash
yarn zaytra build                # monorepo first: package dist, SDL, DBOS
yarn --cwd admin install         # admin shell dependencies (separate Yarn project)
yarn workspace zaytra build      # bundle, assets, platform.json, admin shell and .d.ts
yarn workspace zaytra build --no-types              # without .d.ts (runtime image)
yarn workspace zaytra build --write-dependencies    # update dependencies in package.json
```

`scripts/build.ts` runs a single esbuild call (`format: "esm"`, `splitting: true`) over all
subpaths, `services/<name>/runtime`, `apps/<code>/index`, `bootstrap/main`,
`gateway/gateway-admin.config`, `bin/runtime` and `bin/zaytra`. Shared code goes to `dist/chunks/`.

- `@zaytra/*` are inlined from source, so a module shared by several subpaths ends up in the bundle
  once; a metafile check fails if an internal module ends up in two outputs.
- All other bare imports stay external and become the package's `dependencies`.
- `@zaytra/cli` is a dependency at its exact current version: the `zaytra` bin resolves it at run
  time, so the build adds it explicitly, and `changeset version` updates it when the CLI version
  changes.
- The official DBOS SDK and Drizzle adapter are external dependencies. The runtime uses the SDK's
  own schema command to initialize the workflow database.
- The AWS signing, OpenTelemetry and Prometheus gateway plugins are pinned to the tested versions
  from the workspace. Verify the archive dependency tree with
  `yarn workspace zaytra release preflight` before publication.

After bundling, the shared SDL (`dist/graphql/`), unit SDL and migrations (`dist/services/<name>/`,
`dist/apps/<code>/`) are copied into `dist/`, and `dist/platform.json` is written. Bootstrap and the
`apps` service find units only through this manifest; in the monorepo its counterpart
`.zaytra/build/platform.json` is written by `yarn zaytra build`.

### Admin shell

The next step (`scripts/admin-shell.ts`) builds the admin shell: `yarn --cwd admin build:runtime`
(`next build`, `output: "standalone"`) and copies `server.js`, `.next/` (without `cache`),
`.next/static/`, `public/` and `package.json` with `"type": "commonjs"` (the `zaytra` package is
ESM) into `dist/admin-shell/`. The traced standalone `node_modules` is not copied: `npm pack`
excludes it. Application code, including the portal packages `admin-locales/*`, `editorjs-toolbar`
and `rich-text`, is inlined into the Next chunks.

The shell does not depend on environment values at build time: everything that varies per customer
(GraphQL path, `admin.asset_origins`, Sentry, branding) it reads at startup from `zaytra.yml`
([[specs/docs/configuration/bootstrap-config]], section "Admin shell runtime configuration"), so a
single tarball works with any `zaytra.yml`.

## Dependencies

`dependencies` are computed from the external imports of the bundle (`scripts/dependencies.ts`):

- the range is taken from the `package.json` of the workspace whose code imports the package, taking
  the root `resolutions` into account; an import not declared in the importing workspace is an
  error;
- if different workspaces load different installed versions of the same package, the build fails:
  they cannot coexist in a single `node_modules` on the customer side;
- `@nestjs/common`, `@nestjs/core`, `drizzle-orm`, `graphql`, `reflect-metadata`, `zod` are
  `peerDependencies` with the declared range; `eslint` (for `zaytra/eslint`) and `@types/node` (for
  `zaytra/tsconfig`) are optional peers.

The admin shell runtime dependencies are the packages its server loads from `node_modules`. They are
determined by the standalone trace: trace packages that are not transitive dependencies of other
trace packages (optional peers, e.g. `@opentelemetry/api` of `next`, are not counted). Currently
these are `next`, `react`, `react-dom`, `graphql` (peer), `require-in-the-middle` and
`import-in-the-middle`; the remaining `admin/package.json` dependencies are inlined into the bundle
and do not end up in `zaytra`. Each such package is declared in the `dependencies` of
`admin/package.json`; the range is taken from there, and for a package shared with the backend, the
version installed in `admin/` must fall within the backend range (admin has its own lockfile).
`next.config.ts` excludes `typescript` (needed by Next only during development) and `@sentry/nextjs`
(inlined into the bundle) from the trace.

The shell from the tarball has been verified with installation via npm 11, Yarn 4
(`nodeLinker: node-modules`) and pnpm 9: the server finds `next` and `react` in the project's
`node_modules`, including in pnpm's strict layout, where they are available as direct dependencies
of `zaytra`. The project declares the `graphql` peer itself (npm installs peers automatically). Yarn
PnP is not supported: the Next standalone server loads packages via `require`.

The build fails if `package.json` is out of date, unless `--write-dependencies` is passed.

## Types and public API

`scripts/declarations.ts` builds the entry point declarations with `tsc` and runs api-extractor once
on a shared entry point with all exports of all subpaths. The result is `dist/types/index.d.ts`,
where each internal type is declared exactly once, and `dist/<subpath>.d.ts` only re-export from it
via a relative path. Therefore augmentations via `zaytra/rbac` or `zaytra/graphql` see the types of
`zaytra/runtime`, and `DBOS` from `zaytra/workflow` and `zaytra/dbos` is the same class. If
different subpaths export different declarations under the same name, they get a subpath suffix in
the shared file. The explicit export list in `src/workflow.ts` keeps the platform's database and
recovery hooks private.

- Internal packages (`@zaytra/*`, `@dbos-inc/*`) are listed in `bundledPackages` explicitly:
  api-extractor matches patterns only against `dependencies`. The declarations contain no imports of
  unpublished packages.
- A name that is absent from the JS subpath (e.g. `WorkflowQueue` in `zaytra/dbos`) is re-exported
  as `export type`; `zaytra/tsconfig` enables `verbatimModuleSyntax`.
- The smoke test checks the `RbacResourceRegistry` and `GlobalIdTypeRegistry` augmentations, `DBOS`
  compatibility across subpaths, and that a type-only export is not available as a value.

The reports `api/zaytra.api.md` (declarations) and `api/subpaths.api.md` (subpath contents) are
committed and pin the public API. A local build updates them; in CI (`CI` is set), a mismatch with
the committed report is an error. A report change in a PR means a public API change.

## Launcher

`zaytra-runtime` reads the project's `zaytra.yml` (`CONFIG_FILE`) and, depending on `ZAYTRA_MODE`
(`all`, `backend`, `gateways`, `admin`, `edge`), starts the selected processes.

- backend — `dist/bootstrap/main.js` with `ZAYTRA_PLATFORM_MANIFEST=dist/platform.json`;
- gateway — `hive-gateway` from the dependencies with `dist/gateway/gateway-admin.config.js` and the
  supergraph from `ZAYTRA_SUPERGRAPH` (default `.zaytra/build/supergraph-admin.graphql`);
- Admin — `dist/admin-shell/server.js` with `HOSTNAME`/`PORT` from `admin.server` and an absolute
  `CONFIG_FILE`: the Next server does a `chdir` into its own directory, and the shell reads the same
  `zaytra.yml`. Without the launcher, the server can also be started directly from the project root
  (`node node_modules/zaytra/dist/admin-shell/server.js`): `zaytra.yml` is searched upward from the
  shell directory inside `node_modules`.

## Smoke test

```bash
yarn workspace zaytra smoke             # npm pack, subpath import, tsc, eslint
yarn workspace zaytra smoke --runtime   # plus zaytra-runtime in backend mode up to /ready
```

The smoke test installs the tarball into a clean directory via npm 11: npm 10 from Node 22 fails on
the `better-auth` peer set. `--runtime` requires PostgreSQL with migrations, Redis REST and a `.env`
from `ZAYTRA_SMOKE_ENV_FILE` (default `.env` in the root); missing Admin context, IAM and SMTP keys
are generated for a single run. In CI, the smoke test with `--runtime` runs against
`docker compose up postgres redis redis-rest`.

The `Smoke` workflow (`.github/workflows/smoke.yml`) runs it, then checks the client path from the
tarballs: `zaytra create` outside the workspaces, `zaytra add service reports` (a `defineService`
service), an App and admin modules, the build and the migrations against the project's own
`docker-compose.yml`. `scripts/smoke-client-project.mjs` then starts `zaytra-runtime` with
`ZAYTRA_MODE=all` and checks:

- the admin API through the admin gateway: sign up, organization and project creation, a platform
  query and `reportsStatus` answering `"ok"`, and an unauthenticated request refused;
- the admin panel in Chromium: sign in, profile completion, the organization page, the project card
  opening the project home page, project pages and the `reports` admin module, with no page errors,
  no 404 and no 5xx responses.

The runtime log and screenshots are uploaded as the `client-project-smoke` artifact. Locally, run
the script against a built and migrated project; `CHROMIUM_EXECUTABLE_PATH` selects a browser that
is not installed by `playwright install`:

```bash
node scripts/smoke-client-project.mjs --project ../client --service reports --admin-module reports
```

The `npm pack` report is written to `packages/zaytra/.build/pack-report.json`; the tarball budget is
15 MiB. Measurement of 2026-10-20 (version 0.0.3, without admin shell): 1.45 MiB packed, 7.27 MiB
unpacked, 462 files.
