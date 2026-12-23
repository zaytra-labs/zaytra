---
title: Platform, CLI and application authentication packages
status: accepted
distribution: public
related:
  - specs/docs/architecture/overview
  - specs/docs/architecture/service-structure
  - specs/docs/configuration/bootstrap-config
  - specs/docs/configuration/build-config
  - specs/docs/configuration/codegen-config
  - specs/AGENTS.md
---

# Delivering Zaytra to customers

This decision describes the distribution contract. The migration order records the original rollout.

## Decision

Zaytra is delivered in a hybrid way:

- the core is published to npm as exactly two packages: `zaytra` (runtime) and `@zaytra/cli` (tools,
  the `zaytra` binary). `zaytra` also has a `zaytra` bin that runs `@zaytra/cli`, its dependency of
  an exact version, so `npx zaytra create` works before a project exists;
- the customer works in their own repository with a fixed directory structure created by
  `npx zaytra create`; the CLI finds services, Apps, migrations, GraphQL schemas and admin modules
  only by this structure;
- all internal packages (`service-runtime`, `workflow-runtime`, `rbac`, `event-contracts` and
  others), platform services, built-in Apps, the gateway and the built admin shell are embedded in
  `zaytra`. They are not published separately. Only subpath exports with libraries and SDKs are
  available to the customer; platform services, built-in Apps and the shell are loaded by bootstrap
  and the CLI by internal paths and are not public APIs;
- the admin is delivered pre-built: the customer does not build Next.js and attaches their own admin
  modules at runtime as Module Federation remotes (the "Admin" section);
- executable specifications are part of every Zaytra project and work in a customer project exactly
  as in the monorepo: the same `specs/` layout, rules, schema, commands and checks. The platform
  specs are delivered in `zaytra` and are read-only context for the specs of the customer product
  (the "Specifications" section).

Customer applications that sign their users in to Zaytra IAM use a third package, `@zaytra/auth`
(`packages/auth`): the browser client, the React components and the route handler of the IAM
headless API. It is published on its own because it runs in the customer's application, not in the
platform, and must use the application's React instead of the copy that `zaytra` pins for the admin
shell. React is its optional peer dependency. The admin shell bundles `@zaytra/auth`, so a change to
it is released together with a new `zaytra` version.

The packages are versioned independently: `zaytra` depends on the exact `@zaytra/cli` version it
works with, so a new CLI version is released with a new `zaytra` version, and a change to `zaytra`
alone releases only `zaytra`. At startup the CLI checks that the installed `zaytra` requires its
version.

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

| Export                  | Source in the monorepo                                                                           |
| ----------------------- | ------------------------------------------------------------------------------------------------ |
| `zaytra/service`        | `packages/service-framework`                                                                     |
| `zaytra/limits`         | `packages/service-config` and `packages/service-runtime`                                         |
| `zaytra/runtime`        | `packages/service-runtime`                                                                       |
| `zaytra/workflow`       | `packages/workflow-runtime`                                                                      |
| `zaytra/dbos`           | `packages/dbos` (DBOS SDK, otel, drizzle-datasource)                                             |
| `zaytra/config`         | `packages/service-config`                                                                        |
| `zaytra/context`        | `packages/request-context`                                                                       |
| `zaytra/rbac`           | `packages/rbac`                                                                                  |
| `zaytra/events`         | `packages/event-contracts`                                                                       |
| `zaytra/broker`         | `packages/broker-contracts`                                                                      |
| `zaytra/graphql`        | `graphql-resolver`, `graphql-global-id`, `graphql-admin-foundation`                              |
| `zaytra/drizzle`        | `packages/drizzle-query`                                                                         |
| `zaytra/cache`          | `packages/cache`                                                                                 |
| `zaytra/observability`  | `packages/observability`                                                                         |
| `zaytra/reference-data` | `packages/reference-data`                                                                        |
| `zaytra/rich-text`      | `packages/rich-text`                                                                             |
| `zaytra/safe-http`      | `packages/safe-http`                                                                             |
| `zaytra/rate-limit`     | `packages/rate-limit`                                                                            |
| `zaytra/phone`          | `packages/phone`                                                                                 |
| `zaytra/app-sdk`        | `packages/app-sdk`, `packages/app-graphql-runtime`                                               |
| `zaytra/admin`          | Admin SDK: extension contract, hooks, ui-kit, shared components (`admin-data-grid` and the like) |
| `zaytra/tsconfig`       | base `tsconfig.json` for a customer project                                                      |
| `zaytra/eslint`         | lint rule config of the template (bans direct imports of DBOS and internal `zaytra` paths)       |

The table records the initial layout. The set of exports is a public API and changes only with a
changelog entry and a codemod.

Inside `zaytra`, but outside the exports (the `exports` field does not expose these paths, and the
template lint rule forbids importing by file path):

| Directory in `dist/`    | Source in the monorepo                                                                                    | Loaded by                  |
| ----------------------- | --------------------------------------------------------------------------------------------------------- | -------------------------- |
| `dist/services/<name>/` | `services/<name>` (iam, audit, billing, media, notifications, operations, events, apps, workflow-control) | bootstrap                  |
| `dist/apps/<code>/`     | built-in Apps (`apps/zaytra-smtp`)                                                                        | `apps` service, CLI        |
| `dist/bootstrap/`       | `services/bootstrap`                                                                                      | bin `zaytra-runtime`       |
| `dist/gateway/`         | `infra/federation`                                                                                        | `zaytra gateway`, image    |
| `dist/admin-shell/`     | `admin/` (Next standalone) with `admin-locales/*` and `editorjs-toolbar`                                  | `zaytra admin`, image      |
| `dist/graphql/`         | shared SDL (`packages/reference-data/graphql`, relay `Node`, shared scalars)                              | `zaytra codegen`, `schema` |
| `dist/specs/`           | `specs/AGENTS.md`, `specs/schema/`, `specs/canonical/`, `specs/docs/AGENTS.md`, public docs               | `zaytra specs`             |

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
  `dist/admin-shell/`. The customer does not need `next`. The customer gets `react`, `react-dom` and
  the other shared admin singletons at runtime from the shell; for types and building remote modules
  they are installed by `@zaytra/cli`.
- The CLI builds customer code with `zaytra/*` and all singleton libraries (`graphql`, `@nestjs/*`,
  `drizzle-orm`, `reflect-metadata`) as external. Bundling any of them into the customer bundle
  creates a second instance and is a build error.

## The `@zaytra/cli` package

The `zaytra` binary. Not needed in the production image.

| Command                                                                             | Purpose                                                                   |
| ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| `npx zaytra create <dir> [--template minimal\|example]`                             | create a customer project                                                 |
| `zaytra add service <name>` / `zaytra add app <code>` / `zaytra add admin <module>` | create a directory from a template                                        |
| `zaytra dev [--runtime <name>]`                                                     | build, bootstrap, watch                                                   |
| `zaytra codegen`                                                                    | resolver types and Zod schemas, types of admin module GraphQL documents   |
| `zaytra schema build`                                                               | supergraph from platform and customer subgraphs                           |
| `zaytra db migrate`                                                                 | platform migrations from `zaytra`, then customer services and Apps        |
| `zaytra gateway`                                                                    | start the gateway from the `zaytra` package                               |
| `zaytra admin dev\|build`                                                           | the ready shell + remote modules from `admin/` and `apps/*/admin/`        |
| `zaytra validate` / `zaytra e2e codegen\|test`                                      | project validation, including specs, and e2e of customer services         |
| `zaytra openapi -s <service>`                                                       | OpenAPI of a service that has a REST surface                              |
| `zaytra build`                                                                      | build services, Apps, the admin and images                                |
| `zaytra deploy generate\|infrastructure`                                            | as now                                                                    |
| `zaytra specs sync\|validate\|check-changes\|compose <spec-id>`                     | the same specs commands as in the monorepo                                |
| `zaytra skills sync`                                                                | the agent skills of the installed `zaytra` into `.claude/skills/`         |
| `zaytra upgrade [--to <version>]`                                                   | bump `zaytra` and `@zaytra/cli`, codemods, codegen, specs and skills sync |

The `prettier` command remains only in the framework monorepo: on the customer side, formatting is
configured with regular prettier.

## Customer project structure

```
my-platform/
  package.json            # dependencies: zaytra; devDependencies: @zaytra/cli — the version zaytra requires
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
  specs/                                    # the same layout as in the monorepo ("Specifications")
    canonical/                              # specs of the product
    docs/                                   # product architecture, ADRs, patterns
    system/                                 # platform specs, written by zaytra specs sync
  AGENTS.md                                 # created by zaytra create, links specs/AGENTS.md
  CLAUDE.md                                 # created by zaytra create, imports AGENTS.md
  .githooks/{pre-commit,commit-msg}         # specs checks before a commit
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

Each platform service (`iam`, `audit`, `media`, `notifications`, `events`, `apps`,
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
- Example for the IAM `Project` entity: a customer service stores its project data in its own tables
  by `project_id`, adds fields via `extend type Project @key(fields: "id")`, reacts to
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
    services:
      [iam, media, notifications, audit, events, apps, workflow-control, operations, billing]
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
shipping the shell as sources, pinning `next`, `react` and the UI kit on the customer side, and
turns shell internals into a public API.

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
- shared singletons: `react`, `react-dom`, `@apollo/client`, `@apollo/client/react`,
  `ag-grid-react`, `ag-grid-community`, `react-intl`, `react-hook-form` and `zaytra/admin` itself,
  so that the ui-kit and contexts exist in a single instance. The UI kit is shadcn/ui on Radix
  (`radix-ui`), bundled into `zaytra/admin`; its Tailwind stylesheet is built with the shell, so
  remote modules use SDK components and inline layout rather than their own utility classes. The
  list and versions live in `@zaytra/admin-contract` (`ADMIN_SHARED_MODULES`), which is used by the
  shell and `zaytra admin build`. The shell pins the versions, and the descriptor's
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
and passes to the browser through a server component. Branding (name, logo, theme tokens) is set in
`zaytra.yml`, without forking the shell.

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
  hooks). The rest of the shell code, including the UI kit and Apollo, is embedded in chunks and is
  not included in the dependencies.

## Specifications

### Decision

A customer project works with specifications exactly as the framework monorepo does. There is one
specs framework: one `specs/` layout, one set of rules, one frontmatter schema, one validator and
one set of `zaytra specs` commands. The monorepo is not a special case: it is the project that owns
the Zaytra platform specs.

Every Zaytra project, the monorepo included, has the same `specs/` layout:

```
specs/
  AGENTS.md          # the rules; the source in the monorepo, managed by zaytra specs sync elsewhere
  schema/            # the frontmatter schema; same ownership as AGENTS.md
  index.md           # the start page of the project specs
  canonical/         # the specs of this project
  docs/
    AGENTS.md        # the documentation rules; same ownership as specs/AGENTS.md
    ...              # the documentation of this project: architecture, ADRs, patterns
  system/            # the specs of the platform the project builds on; read-only, in .gitignore
```

The only difference between the monorepo and a customer project is data: what their own specs
describe and whether `specs/system/` has content. The monorepo describes the platform and builds on
nothing, so its `specs/system/` is empty. A customer project describes its product and builds on the
platform, so its `specs/system/` holds the Zaytra specs. The rules, the commands, the checks and the
way agents and people work are the same.

The rejected options are keeping specs only in the monorepo, which leaves customer products without
a contract and hides platform behaviour from customer agents, and a separate, reduced rule set for
customers, which makes the two kinds of projects drift apart.

### The system layer

- `dist/specs/` in `zaytra` contains `specs/AGENTS.md`, `specs/docs/AGENTS.md`, `specs/schema/`,
  every canonical spec of the monorepo and the documents of `specs/docs/` whose frontmatter has
  `distribution: public`. Documents without this field, plans and internal ADRs are not delivered.
- `zaytra specs sync` writes the rules and the schema of the installed `zaytra` to
  `specs/AGENTS.md`, `specs/docs/AGENTS.md` and `specs/schema/`, and the specs and public documents
  to `specs/system/canonical/` and `specs/system/docs/`. `zaytra create` and `zaytra upgrade` run
  it, and in a customer project `zaytra specs validate` fails when these files differ from the
  installed version. In the monorepo these files are the source and there is nothing to compare.
- The delivered specs and documents keep the paths of the monorepo in their wiki links. Sync
  rewrites `[[specs/canonical/...]]` to `[[specs/system/canonical/...]]` and `[[specs/docs/...]]` to
  `[[specs/system/docs/...]]`, so links and `includes` refs resolve inside the system layer. The
  delivered rules files are not rewritten and therefore link only to paths that exist in both kinds
  of projects. The build drops links to documents that are not delivered from the delivered copies
  (a relation in the frontmatter is removed, a link in the text becomes plain text) and fails when a
  delivered file still links to a file outside the package; in a customer project
  `zaytra specs validate` fails on a broken link in `specs/system/`.
- The rules files and the schema are committed, so people, agents and code review see them at the
  same paths as in the monorepo. `specs/system/` is in `.gitignore`.
- Managed files and `specs/system/` are read-only in a customer project. A change to them is a
  change to the framework.
- `zaytra upgrade` reports the system specs, business rules and scenarios that the new version adds,
  changes or retires.

### Layers and references

- The specs of a project are its own layer. The platform specs in `specs/system/` are the `zaytra`
  layer. The layers differ in the level of abstraction, not in the rules: platform specs describe
  platform services, shared contracts and extension points; product specs describe the services,
  features, Apps and contracts of the product and rely on platform behaviour through `includes`,
  `depends_on` and `related` instead of restating it.
- Spec, business rule and scenario IDs are unique within a layer, so a new platform release cannot
  collide with a customer ID.
- A reference to a spec of the own layer is unqualified. A reference to the `zaytra` layer is
  qualified: `spec: zaytra:u5k2` with `ref: "[[specs/system/canonical/shared/durable-mutation]]"`.
  `zaytra specs compose` prints such requirements as `zaytra:BR-<short-id>` and marks them
  read-only. Inside `specs/system/` an unqualified `spec` refers to the `zaytra` layer itself, so
  the platform specs are delivered without changing their `includes`. The rule is the same in the
  monorepo, which simply has nothing to reference in `specs/system/`.
- References go only from a project to the platform. Composition only adds requirements: a project
  cannot change, override or relax a platform requirement, and a stricter product rule is a
  requirement of the project spec itself.

### Coding agents and checks

Specs are made mandatory by three levels that work the same way in the monorepo and in a customer
project. Instructions tell an agent what to do; the checks reject a change that did not do it.

**Instructions.** The root `AGENTS.md` of every project links `specs/AGENTS.md` and
`specs/docs/AGENTS.md`. Agents that do not read `AGENTS.md` get an entry file that imports it: a
`CLAUDE.md` with the single line `@AGENTS.md`. In the monorepo these files are written by hand; in a
customer project `zaytra create` writes them. An agent therefore reads the same rules from the same
paths in both, sees the platform specs in `specs/system/`, and follows the workflow of
`specs/AGENTS.md` ("Workflow and checks"): read the effective view with `zaytra specs compose`,
update the spec together with the behaviour, run the checks.

**The structure check.** `zaytra specs validate` checks the specs themselves: structure, IDs, links,
composition, managed files and `specs/system/` against the installed `zaytra`. Verification is
optional. `zaytra specs record-results` writes it from test reports, and the local change check
rejects a result written by hand. Only local verification checks for a link per scenario. CI runs
structure and implementation checks without evaluating statuses. A failure before verification is
`failed` and a regression is `degraded`. The validator neither runs tests nor propagates status
through includes. It also requires:

- every path in `implementation` to exist;
- every service in `services/<name>/` and every App in `apps/<code>/` to have a composition spec in
  `specs/canonical/services/<name>/index.md` or `specs/canonical/apps/<code>/index.md`.

**The change check.** `zaytra specs check-changes --base <ref>` compares the change with its base.
It fails when a file listed in the `implementation` of a spec changed and that spec did not, and
when a service or an App was added without its composition spec. A commit that does not alter
observable behaviour (a refactoring, a dependency bump) records it with the trailer
`Spec-Unchanged: <spec-id> - <reason>`. There is no option or label that accepts a whole change:
they left no record of the affected specs or the reason. A file with reasons in `specs/` was
rejected too, because it would stay in the main branch after the behaviour changes. A reason in the
commit belongs to one change, and the next change to the file needs a new one.

**Where the checks run.**

- `.githooks/pre-commit` runs `zaytra specs validate`, and `.githooks/commit-msg` runs
  `zaytra specs check-changes --staged` with the commit message, which a pre-commit hook does not
  have yet, so an agent gets the error before it pushes. The `postinstall` script of the root
  `package.json` sets `git config core.hooksPath .githooks`, so the hook is active after the
  dependencies are installed (Yarn does not run `prepare` on install). In a customer project the
  script is `zaytra setup`: it sets the hook path only when the project is the top level of its own
  repository, writes only `specs/system/`, so an edit to the committed rules still fails validation,
  and never fails the installation, for example in an image build. `zaytra create` initialises git
  and sets the hook path itself, unless the directory is inside another repository, which it leaves
  unchanged.
- `zaytra validate` includes both checks, and CI runs it on every pull request, with the base branch
  as `--base`, after `zaytra specs sync --system-only`, since `specs/system/` is not committed; the
  committed rules and schema are compared, not rewritten. The change check reads the specs from the
  same snapshot as the change: the index with `--staged`, `HEAD` with `--base`. A hook can be
  skipped locally; CI cannot.
- A change to a delivered spec or document changes the `zaytra` package and needs a changeset for
  it.

## Agent skills

### Decision

Coding agents in a customer project get instructions for building on the platform as agent skills:
`zaytra-saas-app` (a product from one prompt), `zaytra-service`, `zaytra-admin-module`,
`zaytra-public-http`, `zaytra-notifications` and `zaytra-smoke-testing`. The skills describe the
contracts of one framework version, so they ship with it, like the platform specs.

- The source is `packages/zaytra/skills/<name>/` in the monorepo: a `SKILL.md` and optional
  `references/`. It is outside any `.claude/` folder, so the skills are never active in the
  monorepo, and every skill starts with a "Scope: customer projects only" section that stops an
  agent in a framework checkout. A change to the API and to the skill that describes it goes in one
  pull request and is checked by the same CI.
- The `zaytra` build checks the skills (folder name `zaytra-<topic>`, frontmatter `name` equal to
  the folder, a description that ends with the customer-project statement, the scope section, at
  most 500 lines in `SKILL.md`, existing `references/` links) and copies them to `dist/skills/`.
- `zaytra skills sync` writes `dist/skills/zaytra-*` into `.claude/skills/` of the project and
  records the files it wrote in `.claude/skills/.zaytra-skills.json`. Only recorded files are ever
  replaced or removed, so a project skill is safe even when its folder has the `zaytra-` prefix; a
  delivered file whose path is taken by a project file that sync did not write is not written and is
  reported as a conflict. `zaytra setup`, the `postinstall` script, runs the sync on every
  installation, including the one in `zaytra create`, so an upgrade brings the skills of the new
  version without a separate step. A `zaytra` version without skills does not fail the installation.
- `.claude/skills/zaytra-*/` and the record are in `.gitignore`, like `specs/system/`: the files are
  derived from the installed package. The project `AGENTS.md` names the folder, so agents that do
  not load `.claude/skills/` read the skill files directly.
- A change to a skill changes the `zaytra` package and needs a changeset for it.

The rejected options are a separate public skills repository, which needs a second release channel
and lets the skills drift from the installed version, and a Claude Code plugin installed from the
npm package, which downloads the whole runtime for a few Markdown files. A plugin marketplace can be
added later at the root of the public `zaytra-labs/zaytra` repository, pointing at
`packages/zaytra/skills/`, so every release tag is also a plugin version.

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
10. Specifications: layer-aware validator and composition in `@zaytra/cli`, qualified `zaytra:`
    references with layer-aware resolution and the `zaytra:` pattern in `specs/schema/`,
    `distribution: public` in `specs/docs/`, `dist/specs/` in `zaytra`, `zaytra specs sync` with
    link rewriting, the new `validate` rules, the test scan extended to `apps/` and
    `zaytra specs check-changes`; in the monorepo, fixing the `implementation` paths that no longer
    exist and adding the composition spec of `bootstrap`, then `CLAUDE.md`, `.githooks/pre-commit`
    and the change check in CI; in the project template and `examples/basic`, the specs section,
    `AGENTS.md`, `CLAUDE.md`, the hook and the CI workflow running `zaytra validate`.

## Open questions

- CLI package name: `@zaytra/cli` requires the `@zaytra` npm organization; the fallback is
  `zaytra-cli`.
- Registry for the closed beta: GitHub Packages or public npm right away.
