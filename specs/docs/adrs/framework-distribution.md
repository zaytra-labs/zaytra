---
title: Delivering Zaytra to customers as two packages with a fixed project structure
status: accepted
related:
  - specs/docs/architecture/overview
  - specs/docs/architecture/service-structure
  - specs/docs/configuration/bootstrap-config
  - specs/docs/configuration/build-config
  - specs/docs/configuration/codegen-config
---

# Delivering Zaytra to customers

The document describes the target state. The current implementation is still monorepo-based: the
changes listed below are carried out in separate steps from the "Migration order" section.

## Decision

Zaytra is delivered in a hybrid way:

- the core is published to npm as exactly two packages: `zaytra` (runtime) and `@zaytra/cli` (tools,
  the `zaytra` binary). `zaytra` also has a `zaytra` bin that runs `@zaytra/cli`, its dependency of
  the same version, so `npx zaytra create` works before a project exists;
- the customer works in their own repository with a fixed directory structure created by
  `npx zaytra create`; the CLI finds services, Apps, migrations, GraphQL schemas and admin modules
  only by this structure;
- all internal packages (`service-runtime`, `workflow-runtime`, `rbac`, `event-contracts` and
  others), platform services, built-in Apps, the gateway and the built admin shell are embedded in
  `zaytra`. They are not published separately. Only subpath exports with libraries and SDKs are
  available to the customer; platform services, built-in Apps and the shell are loaded by bootstrap
  and the CLI by internal paths and are not public APIs;
- the admin is delivered pre-built: the customer does not build Next.js and attaches their own admin
  modules at runtime as Module Federation remotes (the "Admin" section).

Both packages are released with the same version. At startup the CLI checks that the version of the
installed `zaytra` matches its own and suggests `zaytra upgrade`.

## Rationale

- A starter repository without packages cannot be updated: every core release turns into a manual
  merge. Packages allow updating with a single command.
- Two packages instead of ~30 remove the compatibility matrix on the customer side: "Zaytra 0.4" is
  a single pair of versions.
- A fixed structure replaces path configuration: the CLI does not need `build.config.json` and
  `codegen.ts` in every service, and a new service appears by creating a directory.
- Internal packages and platform service code can be freely rearranged and renamed: the public
  contract is only the `zaytra` subpath exports, the project structure, the extension mechanisms
  (`contributions`, typed events, federation) and the admin extension contract.

## The `zaytra` package

### Subpath exports

| Export                  | Source in the monorepo                                                                                |
| ----------------------- | ----------------------------------------------------------------------------------------------------- |
| `zaytra/runtime`        | `packages/service-runtime`                                                                            |
| `zaytra/workflow`       | `packages/workflow-runtime`                                                                           |
| `zaytra/dbos`           | `packages/dbos` (DBOS SDK, otel, drizzle-datasource)                                                  |
| `zaytra/config`         | `packages/service-config`                                                                             |
| `zaytra/context`        | `packages/request-context`                                                                            |
| `zaytra/rbac`           | `packages/rbac`                                                                                       |
| `zaytra/events`         | `packages/event-contracts`                                                                            |
| `zaytra/broker`         | `packages/broker-contracts`                                                                           |
| `zaytra/graphql`        | `graphql-resolver`, `graphql-global-id`, `graphql-subscription-transport`, `graphql-admin-foundation` |
| `zaytra/drizzle`        | `packages/drizzle-query`                                                                              |
| `zaytra/cache`          | `packages/cache`                                                                                      |
| `zaytra/observability`  | `packages/observability`                                                                              |
| `zaytra/reference-data` | `packages/reference-data`                                                                             |
| `zaytra/rich-text`      | `packages/rich-text`                                                                                  |
| `zaytra/safe-http`      | `packages/safe-http`                                                                                  |
| `zaytra/rate-limit`     | `packages/rate-limit`                                                                                 |
| `zaytra/phone`          | `packages/phone`                                                                                      |
| `zaytra/app-sdk`        | `packages/app-sdk`, `packages/app-graphql-runtime`                                                    |
| `zaytra/admin`          | Admin SDK: extension contract, hooks, ui-kit, shared components (`admin-data-grid` and the like)      |
| `zaytra/tsconfig`       | base `tsconfig.json` for a customer project                                                           |
| `zaytra/eslint`         | lint rule config of the template (bans direct imports of DBOS and internal `zaytra` paths)            |

The table records the initial layout. The set of exports is a public API and changes only with a
changelog entry and a codemod.

Inside `zaytra`, but outside the exports (the `exports` field does not expose these paths, and the
template lint rule forbids importing by file path):

| Directory in `dist/`    | Source in the monorepo                                                                        | Loaded by                  |
| ----------------------- | --------------------------------------------------------------------------------------------- | -------------------------- |
| `dist/services/<name>/` | `services/<name>` (iam, audit, project, media, notifications, events, apps, workflow-control) | bootstrap                  |
| `dist/apps/<code>/`     | built-in Apps (`apps/zaytra-smtp`)                                                            | `apps` service, CLI        |
| `dist/bootstrap/`       | `services/bootstrap`                                                                          | bin `zaytra-runtime`       |
| `dist/gateway/`         | `infra/federation`                                                                            | `zaytra gateway`, image    |
| `dist/admin-shell/`     | `admin/` (Next standalone) with `admin-locales/*` and `editorjs-toolbar`                      | `zaytra admin`, image      |
| `dist/graphql/`         | shared SDL (`packages/reference-data/graphql`, relay `Node`, shared scalars)                  | `zaytra codegen`, `schema` |

The code of platform services, their modules, repositories and workflows is not a public API: the
customer extends them only with the mechanisms from the "How services are embedded" section. The
`admin-locales/*` packages are embedded into the services and the shell that use them; they have no
separate export.

Not part of the delivery: `packages/dbos-dynamodb`, `packages/woodpecker-config-service` (not used
by the platform) and `apps/test-twilio` (a test App of the monorepo). `packages/service-build-tools`
and `packages/cli` are part of `@zaytra/cli`.

### Build rules

- Internal code is built by a single multi-entry ESM build with shared chunks (`splitting`), so that
  each internal module exists in a single instance no matter how many subpaths use it.
- Third-party libraries are not bundled and remain `dependencies` of the `zaytra` package.
- Libraries that need a single instance per process (`graphql`, `@nestjs/common`, `@nestjs/core`,
  `drizzle-orm`, `reflect-metadata`) are declared as `peerDependencies`; the project template pins
  their versions.
- DBOS (`packages/dbos`) is embedded in `zaytra/dbos`. Customer code imports DBOS only from there; a
  direct import of `@dbos-inc/dbos-sdk` creates a second instance and is forbidden by the template
  lint rule.
- A patched copy of `@graphql-tools/delegate` is embedded in the gateway (`dist/gateway/`), so the
  customer does not need a yarn patch.
- The package includes the assets of platform services and Apps: migrations, GraphQL SDL,
  notification templates.
- The admin shell is built in the monorepo into a Next standalone artifact and placed in
  `dist/admin-shell/`. The customer does not need `next`. The customer gets `react`, `react-dom`,
  `antd` and the other shared admin singletons at runtime from the shell; for types and building
  remote modules they are installed by `@zaytra/cli`.
- The CLI builds customer code with `zaytra/*` and all singleton libraries (`graphql`, `@nestjs/*`,
  `drizzle-orm`, `reflect-metadata`) as external. Bundling any of them into the customer bundle
  creates a second instance and is a build error.

## The `@zaytra/cli` package

The `zaytra` binary. Not needed in the production image.

| Command                                                                             | Purpose                                                                 |
| ----------------------------------------------------------------------------------- | ----------------------------------------------------------------------- |
| `npx zaytra create <dir> [--template minimal\|example]`                             | create a customer project                                               |
| `zaytra add service <name>` / `zaytra add app <code>` / `zaytra add admin <module>` | create a directory from a template                                      |
| `zaytra dev [--runtime <name>]`                                                     | build, bootstrap, watch                                                 |
| `zaytra codegen`                                                                    | resolver types and Zod schemas, types of admin module GraphQL documents |
| `zaytra schema build`                                                               | supergraph from platform and customer subgraphs                         |
| `zaytra db migrate`                                                                 | platform migrations from `zaytra`, then customer services and Apps      |
| `zaytra gateway`                                                                    | start the gateway from the `zaytra` package                             |
| `zaytra admin dev\|build`                                                           | the ready shell + remote modules from `admin/` and `apps/*/admin/`      |
| `zaytra validate` / `zaytra e2e codegen\|test`                                      | project validation and e2e of customer services                         |
| `zaytra openapi -s <service>`                                                       | OpenAPI of a service that has a REST surface                            |
| `zaytra build`                                                                      | build services, Apps, the admin and images                              |
| `zaytra deploy generate\|infrastructure`                                            | as now                                                                  |
| `zaytra upgrade [--to <version>]`                                                   | bump `zaytra` and `@zaytra/cli`, codemods, codegen                      |

The `prettier` and `specs` commands remain only in the framework monorepo: on the customer side,
formatting is configured with regular prettier, and canonical specs are maintained only for the
core.

## Customer project structure

```
my-platform/
  package.json            # dependencies: zaytra; devDependencies: @zaytra/cli — same version
  zaytra.yml              # runtime configuration
  .env
  docker-compose.yml      # Postgres, MinIO, Redis, Mailpit
  tsconfig.json           # extends "zaytra/tsconfig"
  services/
    <name>/
      src/runtime.ts                        # mandatory entry point: runtimeDeclaration, loadServiceModule
      src/runtime-declaration.ts            # runtime declaration and contributions
      src/api/graphql-admin/schema/*.graphql
      src/api/graphql-admin/generated/      # types.ts, schemas.ts; written only by zaytra codegen
      src/resolvers/admin/
      migrations/domains/<NNNN_name>/*.sql
  apps/
    <code>/
      app.manifest.ts                       # mandatory
      src/index.ts
      src/api/graphql-admin/schema/*.graphql
      migrations/domains/<NNNN_name>/*.sql
      admin/                                # App UI: a remote module, like admin/<module>/
  admin/
    <module>/extension.ts                   # extension descriptor: page, navigation, slots, modals
    <module>/src/**/*.tsx                   # components; import only zaytra/admin
    <module>/src/**/*.graphql               # GraphQL documents for zaytra codegen
    <module>/locales/<lang>.json
  deploy/
    <environment>.yml                       # profile for zaytra deploy generate
  .zaytra/                                  # generated by the CLI, in .gitignore
```

Rules:

- The service name is the directory name in `services/`, the App code is the directory name in
  `apps/`. A clash with the name of a platform service or a built-in App is a CLI error.
- Customer services and Apps have no `package.json`, `build.config.json` or `codegen.ts` of their
  own: dependencies are in the root `package.json`, and build and codegen parameters are set by the
  CLI from the structure.
- The `services.<name>.package` and `services.apps.applications.<code>.module` keys are removed from
  the configuration. Platform services and built-in Apps are taken from `zaytra`, customer ones from
  the directories. Only enabling, ports, databases and other runtime parameters remain in
  `zaytra.yml`.
- The extension mechanism does not change: `contributions` in the runtime declaration, Global ID
  codes from 1000.
- Customer admin modules are built by the CLI into Module Federation remotes and attached by the
  ready shell at runtime (the "Admin" section). The customer does not rebuild the shell.
- Bootstrap and the CLI determine the project root as the directory of the configuration file
  (`CONFIG_FILE`, by default `zaytra.yml` in the current directory). `.zaytra/build` and the assets
  of customer units are resolved relative to it, including in the production image.

## How services are embedded

### Platform services

Each platform service (`iam`, `audit`, `project`, `media`, `notifications`, `events`, `apps`,
`workflow-control`) is built inside `zaytra` in `dist/services/<name>/` together with its assets:
migrations, GraphQL SDL, templates. Bootstrap contains a built-in table
`<name> → () => import("../services/<name>/runtime.js")` with paths inside `dist/`. The customer
does not copy, edit or import the code of these services.

- In `zaytra.yml`, only parameters are set for a platform service: ports, databases, S3, enabling.
- `zaytra db migrate` takes platform service migrations from the package and applies them to the
  service schemas. Updating `zaytra` brings new migrations, and the next `migrate` applies them.
- `zaytra schema build` takes the SDL of platform subgraphs from the package.
- The behaviour of platform services is extended only through public mechanisms: `contributions` of
  customer services (RBAC, audited events, notification definitions, app capabilities), events and
  federation (a customer subgraph extends a platform entity by `@key`).
- Platform service events that the customer relies on are a public API: each has a typed contract in
  `zaytra/events`, and its payload changes under the same changelog and codemod rule as the exports.
  The list of public and internal events is maintained in
  `[[specs/docs/architecture/event-dispatch]]`.
- The UI of platform entities is extended through admin slots (the "Admin" section), not by editing
  shell pages.
- Example for `project`: a customer service stores its project data in its own tables by
  `project_id`, adds fields via `extend type Project @key(fields: "id")`, reacts to
  `projectCreated`, `projectUpdated`, `projectDeleted` via `@EventHandler` and shows its fields in a
  tab through a slot of the project page. There is no synchronous check with rejection before the
  write yet; when a scenario appears, it will be added as a registry in `contributions` that the
  core workflow calls in a separate step before the write.

### Customer services

A customer service is the `services/<name>/` directory. The CLI builds it into
`.zaytra/build/services/<name>/` (`runtime.js`, migrations, SDL), and bootstrap loads it by a path
relative to the project root, under the same `runtime.ts` contract as platform services. Built-in
and customer Apps work the same way: `dist/apps/<code>/` inside `zaytra` and `apps/<code>/`.

Codegen of a customer service automatically includes the shared SDL from `dist/graphql/` (for
example, `LocaleCode` from reference-data) and the mappings of its enums to `zaytra/reference-data`,
as the `codegen.ts` of platform services does now.

### Topology

For bootstrap, a platform service and a customer service are indistinguishable: both are a name in
the registry. `runtimes` in `zaytra.yml` lists services by name regardless of their origin:

```yaml
runtimes:
  monolith:
    services: [iam, project, media, notifications, audit, events, apps, workflow-control, billing]
    roles: [api, worker, scheduler]
```

A modular monolith is all services in one runtime, microservices are several runtimes with different
lists. There is one image per project: `node_modules/zaytra` + `.zaytra/build` (services, Apps and
admin remote modules), and the runtime is selected by an environment variable, as now.

## Admin

### Decision

The admin shell is built once in the monorepo and shipped inside `zaytra` as a Next standalone
artifact. Everything the customer adds (pages of customer services, UI of customer Apps) is attached
at runtime as a Module Federation remote under a single extension contract. The customer never
builds Next and never imports shell internals.

The mechanism relies on the already existing Apps runtime in `admin/src/domains/apps`: the
`AdminAppUiDescriptor` contract, the `@module-federation/enhanced` host runtime with shared
singletons, origin and SHA-256 manifest verification, and localization by App scope.

The rejected option is rebuilding the shell on the customer side with a generated imports file. It
gives SSR for all pages, but requires a `next build` of the whole admin on every customer deploy,
shipping the shell as sources, pinning `next`, `react` and `antd` on the customer side, and turns
shell internals into a public API.

### Layers

1. **Shell** (`dist/admin-shell/`): layout, authentication, navigation, registry, localization,
   Apollo and the pages of platform domains (`workspace`, `system`, `media`, `audit`, `apps`,
   `profile`, `onboarding`) and built-in Apps. These are local modules via `registerModule` with
   SSR, as now.
2. **Admin SDK** (`zaytra/admin`): the only surface imported by customer UI. Extension contract
   types, hooks (extension SDK, modal API, the current organization and project, scopes), the ui-kit
   from `admin/src/ui-kit` and shared components.
3. **Customer remote modules**: `admin/<module>/` and `apps/<code>/admin/`. The CLI builds each into
   a separate remote.

### Extension contract

`AdminAppUiDescriptor` is generalized into an extension descriptor shared by Apps and service UIs:

- the module descriptor is defined in `admin/<module>/extension.ts` with the owning service
  specified, or in `apps/<code>/admin/extension.ts`; `zaytra admin build` writes it together with
  the remote manifest URL and `contentHash` to `.zaytra/build/admin/extensions.json`, not to the
  source `runtime-declaration.ts` or the App manifest: at startup the `apps` service merges this
  file with the `contributions.adminUi` of services and the `admin` field of App manifests (a module
  has exactly one source);
- the shell gets the list of descriptors via GraphQL, taking into account installed Apps and the
  user's scopes, instead of `require.context` and local `local:<code>` registration; built-in Apps
  may remain local shell modules;
- extension points: `page`, `navigation` with placement in a sidebar domain (`system` or a custom
  kebab-case domain, which becomes a separate group), `modals` and named `slots`. The shell declares
  slots on the pages of platform entities, starting with `Project`, so that the UI is extended the
  same way as the backend through federation;
- shared singletons: `react`, `react-dom`, `antd`, `antd-style`, `@ant-design/cssinjs`,
  `@apollo/client`, `@apollo/client/react`, `ag-grid-react`, `ag-grid-community`, `react-intl`,
  `react-hook-form` and `zaytra/admin` itself, so that the ui-kit and contexts exist in a single
  instance. The list and versions live in `@zaytra/admin-contract` (`ADMIN_SHARED_MODULES`), which
  is used by the shell and `zaytra admin build`. The shell pins the versions, and the descriptor's
  `sdkVersionRange` is checked at load time;
- the source of `zaytra/admin` is `admin/src/sdk/`; it does not import `next/*` or shell modules
  (`@/*`), which is checked by a boundary test and the package build;
- the contract contents, slots and shared singletons are a public API with the same changelog and
  codemod rule as the exports.

Only shell pages have SSR; remote pages are rendered on the client.

### Shell runtime configuration

The built shell cannot depend on values baked in at build time. Everything that is currently read
from `NEXT_PUBLIC_*` (`GRAPHQL_ENDPOINT`, `ADMIN_APP_ASSET_ORIGINS`, Sentry, `ZAYTRA_ENVIRONMENT`,
`ZAYTRA_VERSION`, observability), the shell reads at startup from `zaytra.yml` and env on the server
and passes to the browser through a server component. Branding (name, logo, antd theme tokens) is
set in `zaytra.yml`, without forking the shell.

### GraphQL and locales

- `zaytra admin codegen` generates typed documents for `*.graphql` in each module
  (`admin/<module>/**`, `apps/<code>/admin/**`) into `<module>/__generated__/graphql.ts` from the
  project supergraph (`.zaytra/build/supergraph-admin.graphql`). The command is separate because the
  supergraph appears only after `zaytra schema build`. It replaces `admin/codegen.ts` for customer
  code.
- Module locales live in `<module>/locales/<lang>.json` and are loaded in the module scope, like
  `withAppLocalization` for Apps. Platform locales (`admin-locales/*`) are embedded in the shell.

### Build, dev and deploy

- `zaytra admin dev` rebuilds the customer remote modules in rspack watch mode, serves them from its
  own HTTP server and writes dev descriptors with this server's URL to a separate
  `extensions.dev.json`, so that they do not end up in the build's `extensions.json` and in the
  image. There is no HMR: the shell MF runtime loads a remote without the rspack dev client, and the
  page reloads after a rebuild. The dev file is read only with `ZAYTRA_ADMIN_DEV=1` (set by
  `zaytra dev`): the `apps` service takes descriptors from it, and the shell allows the dev server
  origin without an entry in `admin.asset_origins`.
- `zaytra admin build` builds remote modules into `.zaytra/build/admin/<module>/`
  (`mf-manifest.json`, chunks, `contentHash`). The shell is not rebuilt.
- Remote assets are served by the ingress of the `zaytra-runtime` launcher at
  `/_zaytra/admin/modules/<module>/**` from `.zaytra/build/admin/<module>/`, that is, from the shell
  origin (D12). `mf-manifest.json` is served with `no-cache`; chunks and `remoteEntry` with a hash
  in the name are cached forever. The shell requests the manifest by a URL with `contentHash`
  (`?v=<hash>`), so a new module build is not taken from the cache of the previous one. On rebuild,
  one previous generation of files remains in the module directory for already open tabs. For a CDN,
  the list of allowed origins `admin.asset_origins` from `zaytra.yml` is used.
- The shell dependencies in the `zaytra` package are only the packages that the Next server loads
  from `node_modules` per the standalone trace (`next`, `react`, `react-dom`, instrumentation
  hooks). The rest of the shell code, including antd and Apollo, is embedded in chunks and is not
  included in the dependencies.

## Framework repository

The `zaytra-labs/zaytra` monorepo remains the workplace for core development with workspaces. The
published packages are built from it in a separate step. Platform services and Apps in the monorepo
follow the same directory structure as customer ones, so that the CLI uses a single discovery logic.

`examples/basic` is added to the monorepo — a customer project with the fixed structure that depends
on `zaytra` and `@zaytra/cli` only through built tarballs (`npm pack`). CI runs `create`, `codegen`,
`db migrate`, `build`, an e2e scenario of one customer service and loading its admin module in the
ready shell against it.

## Migration order

1. Contracts before delivery: a typed `projectUpdated` and the other platform events that the
   customer relies on, in `event-contracts`.
2. Building the `zaytra` package: exports, internal `dist/` directories, the shared build, embedded
   DBOS and gateway, the shared SDL, a smoke test importing each subpath from the tarball.
3. Runtime: the registry of services and Apps from the built-in table and fixed directories relative
   to the project root; removal of the `package` and `module` keys.
4. CLI: the project root from `CONFIG_FILE`, unit discovery by structure, codegen and build without
   configs in services with external for `zaytra/*` and singletons, platform and customer
   migrations, the gateway.
5. Admin, shell: runtime configuration instead of `NEXT_PUBLIC_*`, extracting the Admin SDK
   (`zaytra/admin`) and adding it to shared, building the shell into `dist/admin-shell/`.
6. Admin, extensions: the generalized descriptor, `contributions.adminUi`, the GraphQL descriptor
   query, slots on the `Project` page; in the CLI, building remotes via rspack, `admin dev` with
   HMR, `admin build`, document codegen.
7. `npx zaytra create` (the `minimal` and `example` templates) and `zaytra add`.
8. `examples/basic` and CI on tarballs; a pipeline publishing both packages with the same version.
9. `zaytra upgrade` and the first codemods.

## Open questions

- CLI package name: `@zaytra/cli` requires the `@zaytra` npm organization; the fallback is
  `zaytra-cli`.
- Registry for the closed beta: GitHub Packages or public npm right away.
