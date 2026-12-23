---
id: "pj7s"
type: shared
title: Structure of the client project and its units
owners:
  - cli
related:
  - "[[specs/canonical/shared/resource-limits]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/shared/runtime-service-composition]]"
  - "[[specs/canonical/services/apps/app-discovery]]"
  - "[[specs/docs/adrs/framework-distribution]]"
implementation:
  - packages/cli/src/platform-manifest.ts
  - packages/service-config/src/platform-manifest.ts
  - packages/service-framework/src/graphql/server.ts
  - packages/service-framework/src/context.ts
  - packages/service-framework/src/definition.ts
  - packages/service-framework/src/http.ts
  - packages/cli/src/service-generation/analyze.ts
  - packages/cli/src/service-generation/generate.ts
  - packages/service-config/src/admin-shell.ts
  - packages/service-config/src/schema.ts
  - packages/cli/templates/project/zaytra.yml
  - packages/cli/templates/project/docker-compose.yml
  - packages/cli/templates/project/_env.example
  - packages/cli/src/scaffold/env.ts
  - packages/cli/src/scaffold/create.ts
  - packages/zaytra/src/bin/project-env.ts
  - packages/zaytra/src/bin/runtime.ts
  - packages/cli/templates/units/service/src/api/graphql-admin/resolvers/QueryResolver.ts.tmpl
  - packages/cli/src/commands/create.ts
  - packages/cli/src/commands/build.ts
  - packages/cli/src/e2e-conventions.ts
  - packages/cli/src/scripts/e2e.ts
  - packages/cli/src/scripts/schema.ts
  - packages/cli/src/scripts/codegen.ts
  - packages/cli/src/unit-conventions.ts
  - packages/cli/src/scripts/build-services.ts
  - packages/graphql-admin-foundation/src/index.ts
  - packages/service-config/src/generated-service.ts
  - packages/service-config/src/project-config.ts
  - packages/cli/src/skills/distribution.ts
  - packages/cli/src/commands/skills.ts
tags:
  - cli
  - build
  - project
---

## Requirements

### BR-pj7a — Units are discovered by directory structure

The CLI must find the project's services and Apps only by a fixed structure: a service is a
`services/<name>/` directory with `src/runtime.ts`, an App is an `apps/<code>/` directory with
`app.manifest.ts`. Build, codegen, subgraph export, migrations, OpenAPI, and dev must derive input
and output paths from this structure without per-unit build configuration files. A directory without
a unit marker must not be built. The project root is determined by the configuration file, not by
the current directory.

#### SC-pj7a — A new service without build configuration

A developer of a client project creates `services/reports/src/runtime.ts` and runs `zaytra build`
from a nested project directory. The CLI builds `reports` into `.zaytra/build/services/reports/` and
records it in `.zaytra/build/project.json` without requiring build configuration files.

#### SC-pj7b — A directory without a unit marker

`services/` contains a `notes/` directory without `src/runtime.ts`. The CLI does not treat it as a
service and does not build it.

### BR-pj7c — Project unit names do not coincide with platform names

A service or App of a client project must not have the name of a service or App of the installed
platform. The CLI must reject such a unit before the build and name the directories that need to be
renamed.

#### SC-pj7c — A project service repeats the name of a platform service

The client project contains `services/billing/src/runtime.ts`, and the platform ships the `billing`
service. `zaytra build` fails with an error that names `services/billing` and builds nothing.

### BR-pj7d — The App code equals the directory name

An App's `app.manifest.ts` must export exactly one manifest whose code equals the App directory
name. The build must reject an App with a different code or with several manifests before writing
the project manifest.

#### SC-pj7d — A manifest with a foreign code

The `apps/crm/` directory exports a manifest with the code `sales`. `zaytra build` fails with an
error that names the expected code `crm` and the found code `sales`.

### BR-pj7e — The CLI matches the version the platform package requires

The `zaytra` package and the CLI are versioned independently, and `zaytra` depends on the exact CLI
version it works with. When run in a project whose installed `zaytra` requires another CLI version,
the CLI must warn about the mismatch and name the required and the running CLI versions.

#### SC-pj7e — Outdated CLI

The project has `zaytra` version `0.0.5` installed, which requires `@zaytra/cli` `0.0.4`, and the
CLI has version `0.0.3`. Any CLI command prints a warning with both CLI versions before execution.

### BR-pj7f — Dependencies of NestJS classes are injected explicitly

Every constructor parameter of a NestJS provider, controller, or resolver in a client project must
have an explicit `@Inject(...)` decorator, because the build does not emit parameter type metadata.
The project lint must reject a parameter without explicit injection.

#### SC-pj7f — A provider without `@Inject`

A project service declares an `@Injectable()` class whose constructor accepts a repository without
`@Inject`. `zaytra build` and `zaytra validate` fail with a lint error for that parameter.

### BR-pj7g — Unit dependencies are declared in the project

A built project unit must not bundle or import internal platform packages (`@zaytra/*`), and a
third-party package imported by the unit code must be declared in the project's `dependencies` or be
a peer dependency of the `zaytra` package installed in the project. Libraries that need a single
instance per process must not be bundled into the unit bundle. Project-local imports must resolve to
the same sources when the project root is reached through a symbolic link.

#### SC-pj7m — A generated service under a symbolic link

A developer builds a project under a symbolic link such as `/tmp` on macOS. The service imports
`#service` and builds without declaring that local alias as a package dependency.

#### SC-pj7g — Importing an undeclared package

A project service imports `jose`, which is installed only as a dependency of the `zaytra` package.
The service build fails with an error that names the file and the package missing from
`dependencies`.

#### SC-pj7k — A platform peer dependency is not installed

A project service imports `graphql`, which is a peer dependency of `zaytra` but is not declared in
the project's `dependencies`, and the package manager has not installed it. The service build fails
with an error that names the package and requires adding it to `dependencies`.

### BR-pj7h — The project manifest lists the built units

A build of a subset of a client project's units must write to `.zaytra/build/project.json` all units
whose build exists and warn about units not yet built instead of failing. The manifest must not
reference a missing build.

#### SC-pj7h — Building one service before the first full build

A new project has a `reports` service and a `crm` App, and the developer runs
`zaytra build -s reports`. The build succeeds, the project manifest contains `reports`, and a
warning names the unbuilt `crm`.

### BR-pj7i — Project migrations are applied from an up-to-date build

`zaytra db migrate` in a client project must apply the migrations of all project units after the
platform ones. If the project manifest is missing, does not contain a discovered unit, or is older
than the unit's migration files, the command must first rebuild the project units.

#### SC-pj7i — A service added after the first build

After `zaytra build`, the developer adds a `reports` service with migrations and immediately runs
`zaytra db migrate`. The command rebuilds the units, and the `reports` migrations are applied.

### BR-pj7j — Project E2E scenarios are found by convention

`zaytra e2e test` must run the project's Playwright scenarios `e2e/**/*.spec.ts` without its own
configuration file, targeting the admin gateway from the project configuration. Archived tests in
`e2e/archive/` and build output in `dist/` must be ignored. `zaytra e2e codegen` must generate
operation types for `e2e/**/*.graphql` from the project supergraph.

#### SC-pj7j — A scenario without Playwright configuration

The project has `e2e/.hidden/reports.spec.ts` and `@playwright/test` in devDependencies, but no
Playwright configuration. `zaytra e2e test` runs the scenario with the admin gateway address from
`zaytra.yml`. The scenario ID in the test title also satisfies the link check for its verified spec.

### BR-pj8a — A new project is created with a single command

`npx zaytra create <directory>` must run on a machine where no Zaytra package is installed: the
published `zaytra` package must provide the `zaytra` command, which runs the `@zaytra/cli` version
it depends on. The command must create a client project only in a nonexistent or empty directory and
write a fixed structure: `package.json` with the `zaytra` version that was run, the `@zaytra/cli`
version it depends on and the required peer dependencies of `zaytra`, `zaytra.yml`, `.env.example`,
`.env`, local development infrastructure, an image `Dockerfile`, and a deployment profile. `.env`
must contain keys generated for this project without which the platform does not start, and the
values from `.env.example` must be preserved. After dependencies are installed, the project must
pass `zaytra codegen`, `zaytra db migrate`, and `zaytra dev` without manual preparation. The
generated runtime must assign the project lifecycle to IAM and must not require a separate project
service, database or subgraph. The generated project must share a stable confidential client secret
between Admin and IAM. Only the Admin server receives the independent versioned cookie encryption
key. Only development may load the Admin secrets from `.env.admin`. Staging and production must
obtain them through the deployment environment. The local template must work with a direct Next.js
server and the integrated launcher without requiring a reverse proxy. Both local environment files
must be private and excluded from Git and image builds. CLI logs must never contain either secret.
The generated environment example must document the local Mailpit settings and the explicit local
transport exception. The default installation must allow local signup without SMTP. Generated
ingress and runtime configuration must expose platform and application authentication prefixes and
the platform OAuth metadata path without publishing internal IAM routes.

The generated configuration must contain an approval of the included SMTP App with an owner, the
supplier, the version and the data it receives. Staging and production start only an approved App.

#### SC-pjzz — Generated authentication routes

A new project publishes the platform and application authentication prefixes and platform OAuth
metadata. Neither its public IAM listener nor its deployment routes expose an application OAuth
discovery path.

#### SC-7zrh — A repeat creation preserves the local credentials

The first invocation creates `.env` and `.env.admin` with owner-only permissions. An attempt to
create the project again in the same directory fails without replacing either file. Starting Admin
with inconsistent client settings fails without printing the supplied values.

#### SC-pj8a — Creating a project in a new directory

On a machine without Zaytra packages, the developer runs `npx zaytra create demo`. The `demo/`
directory gets `package.json` with identical versions of `zaytra` and `@zaytra/cli`, `zaytra.yml`,
`docker-compose.yml`, `Dockerfile`, `deploy/stage.yml`, and `.env` with the admin context signing
key, the application auth root key, and the SMTP credentials encryption key. The generated
configuration lists IAM once and contains no separate Project runtime assignment. The developer can
enable local verification using the commented Mailpit settings. Until then, SMTP is unset and email
verification is optional.

#### SC-pj8b — The directory already contains files

The developer runs `npx zaytra create` for a directory that contains `README.md`. The command fails
with an error that the directory is not empty and writes no files.

#### SC-pj8j — The project CLI command inside a project

In a project created by `npx zaytra create`, the developer runs `npx zaytra --version`. The command
prints the version of the project's `@zaytra/cli`, and does not start `zaytra-runtime`, although
both `zaytra` and `@zaytra/cli` provide a `zaytra` command.

### BR-pj8b — The unit generator registers the unit in the project configuration

`zaytra add service <name>` must create `services/<name>/` from a template and add the service to
`zaytra.yml`: the admin subgraph port is the first free port starting from `10100`, the database
parameters come through a shared configuration anchor, and the name is added to the service list of
the runtime specified explicitly or in `global.runtime`. `zaytra add app <code>` must create
`apps/<code>/` and include the App in `services.apps.applications`. Editing `zaytra.yml` must
preserve comments, anchors, and merge keys. The generator must add to `package.json` the third-party
packages imported by the template code without changing already declared versions. The unit name
must be in kebab-case.

#### SC-pj8c — Two services in a row

In a new project, the developer runs `zaytra add service reports`, then
`zaytra add service crm-sync`. In `zaytra.yml`, `reports` gets port `10100` and `crm-sync` gets
`10101`, both inherit the database parameters from the shared anchor and are listed in the runtime
from `global.runtime`; the file comments are preserved, and the database schema of `crm-sync` is
named `crm_sync`.

#### SC-pj8t — A new service exposes its status through the shared resolver registry

After adding `reports` and running code generation, `Query.reportsStatus` returns `ok` through the
registered status use case. Adding `crm-sync` exposes `Query.crmSyncStatus` independently. A second
owner of either field or a domain wrapper prevents composition. The generated service follows the
class and registry requirements of the Admin query contract.

#### SC-pj8d — A name not in kebab-case

The developer runs `zaytra add service Reports`. The command fails with a name format error and
creates no files.

### BR-pj8c — The generator does not create a unit with a taken name

`zaytra add` must reject a service or App name that the installed platform or a project unit already
has, as well as an existing directory or entry in `zaytra.yml`. A rejection must not leave a
partially created unit or a modified configuration.

#### SC-pj8e — The name of a platform service

The developer runs `zaytra add service iam`, and the platform ships the `iam` service. The command
fails with a taken-name error; `services/iam/` is not created, and `zaytra.yml` does not change.

### BR-pj8d — An admin module is created for an existing owner

`zaytra add admin <module> --service <name>` must create `admin/<module>/` with the service
specified in the module description, and `zaytra add admin --app <code>` must create
`apps/<code>/admin/` for a project App whose module name equals the App code. The service must exist
in the project or the platform, and the App must exist in the project's `apps/`. The generator must
add to the project's `devDependencies` every library that the shell shares with admin modules, so
the declarations of `zaytra/admin` resolve in the project's type check.

#### SC-pj8f — UI for a project App

The project has a `crm` App, and the developer runs `zaytra add admin --app crm`. `apps/crm/admin/`
is created with a module description without a service field, and `zaytra admin build` builds the
`crm` module.

#### SC-pj8g — Unknown owner

The developer runs `zaytra add admin reports --service missing`. The command fails with an error
that the service `missing` was not found and creates no files.

#### SC-pj8k — Shared admin libraries are installed

The developer runs `zaytra add admin --app crm` in a new project. `package.json` gets
`react-hook-form`, `ag-grid-community`, `ag-grid-react` and the other libraries the shell shares, so
a column callback of `DataGrid<Monitor>` gets the `Monitor` row type.

### BR-pj8e — Framework packages are released with their CLI dependency and a changelog entry

A change to the public API report must be covered by the package changeset even when the change
removes an obsolete type or extends an existing method.

`zaytra` and `@zaytra/cli` are versioned independently, and only a package with a new version is
published. Publishing must be rejected if `zaytra` does not depend on the current `@zaytra/cli`
version or the `CHANGELOG.md` of a package being published has no entries for its version. A
prerelease version must be published under the `beta` dist-tag. A change to the sources of a
package, including the public API reports of the `zaytra` package, without a changeset that names
the package must not pass the PR check.

#### SC-pj8h — A platform package that requires another CLI version

`zaytra` depends on `@zaytra/cli` `0.1.0`, and `@zaytra/cli` has version `0.1.1`. The pre-publish
check fails with an error that names both versions, and the packages are not published.

#### SC-pj8i — A new function in the public API without a changeset

A PR adds an export to `zaytra/config` and updates `packages/zaytra/api/subpaths.api.md` but adds no
changeset that names `zaytra`. The PR check fails with an error that a changeset is required.

### BR-pj9a — A new project works with specs like the framework

`zaytra create` must write the specs layout of every Zaytra project: `specs/index.md`,
`specs/canonical/` and `specs/docs/`, a root `AGENTS.md` that links `specs/AGENTS.md` and
`specs/docs/AGENTS.md`, a `CLAUDE.md` that imports `AGENTS.md`, a hook `.githooks/pre-commit` that
runs `zaytra specs validate`, a hook `.githooks/commit-msg` that runs
`zaytra specs check-changes --staged` with the commit message, and a CI workflow that runs
`zaytra validate` on every pull request with the base branch as `--base`. `specs/system/` must be
ignored by git. Outside a git repository, the project must become one with `core.hooksPath` set to
`.githooks`; inside another repository, neither a nested repository nor a change to that
repository's configuration is allowed. After dependencies are installed, `zaytra create` must run
`zaytra specs sync`, so the project passes `zaytra specs validate` without manual preparation.

#### SC-pj9a — Specs of a new project

The developer runs `npx zaytra create demo`. `demo/` gets `specs/index.md`, `AGENTS.md`, `CLAUDE.md`
with the single line `@AGENTS.md`, executable `.githooks/pre-commit` and `.githooks/commit-msg`, and
`.github/workflows/validate.yml`; `git config core.hooksPath` in `demo/` prints `.githooks`. After
the installation, `specs/AGENTS.md` and `specs/system/canonical/` hold the rules and specs of the
installed `zaytra`, and `npx zaytra specs validate` passes.

### BR-pj9f — A project gets the agent skills of its installed zaytra

The `zaytra` package must deliver the agent skills in `dist/skills/`, one `zaytra-<topic>/` folder
per skill with a `SKILL.md`. `zaytra skills sync` must write them into `.claude/skills/` of a
customer project and record the files it wrote in `.claude/skills/.zaytra-skills.json`. It must
replace or remove only recorded files: a recorded file the installed package no longer delivers is
removed, and every file it did not record, whatever the name of its folder, is left unchanged. When
the package delivers a file at a path where the project already has a different file that sync did
not record, sync must keep the project file and report it as a conflict. The `postinstall` script
(`zaytra setup`) must run the sync, so the skills match the installed `zaytra` after every
installation, including the one `zaytra create` runs; a `zaytra` version without `dist/skills/` must
not fail the installation or `zaytra create`, while an explicit `zaytra skills sync` reports it as
an error. `.claude/skills/zaytra-*/` and the record must be ignored by git. In the framework
monorepo the skills must not be active and the command must write nothing. The package build must
fail when a skill has no `SKILL.md`, a `name` that differs from its folder, a description that does
not end with the statement that the skill applies only to customer projects, no customer-project
scope section, or a link to a reference that does not exist.

#### SC-pj9f — Skills after an upgrade

A project has `.claude/skills/zaytra-service/` with `references/schedules.md` from the installed
`zaytra` and its own `.claude/skills/billing-notes/`. The developer installs a `zaytra` version
whose `zaytra-service` has no `references/schedules.md` and that adds `zaytra-billing`. After the
installation `.claude/skills/zaytra-service/` and `.claude/skills/zaytra-billing/` hold the files of
the new version, `references/schedules.md` is gone and `billing-notes/` is unchanged.

#### SC-pj9h — A project skill with a delivered name

Before upgrading to a `zaytra` version with skills, a team keeps its own
`.claude/skills/zaytra-local/SKILL.md` and `.claude/skills/zaytra-service/SKILL.md`. After the
installation both files are unchanged, the installation reports
`.claude/skills/zaytra-service/SKILL.md` as a conflict, and the other delivered skills are written.

#### SC-pj9j — A developer follows the service skill

A developer puts the service skill's named TypeScript and GraphQL examples in a generated `monitors`
service and adds its DataLoader dependency. The service builds against the public package. Code
generation registers its class resolvers, request loader and create workflow. The workflow calls its
own use case for the transaction and emits the event as a child workflow.

#### SC-pj9g — A skill without the customer-project scope

A framework developer adds `packages/zaytra/skills/zaytra-billing/SKILL.md` whose description does
not say that it applies only to customer projects. The `zaytra` package build fails and names the
file and the missing statement.

### BR-pj9b — The unit generator adds a composition spec without a status

`zaytra add service <name>` and `zaytra add app <code>` must write a composition spec without a
status to `specs/canonical/services/<name>/index.md` or `specs/canonical/apps/<code>/index.md` with
an ID that is free in the project layer and the entry file of the unit in `implementation`, unless
the spec already exists.

#### SC-pj9b — A new service has its spec

In a new project the developer runs `zaytra add service reports`.
`specs/canonical/services/reports/index.md` appears without a status and with
`services/reports/src/service.ts` in `implementation`, and `zaytra specs validate` passes.

### BR-pj9c — Development mode does not outlive the CLI

`zaytra dev` must stop the bootstrap process it started when the CLI receives `SIGINT`, `SIGTERM` or
`SIGHUP`, and when the CLI exits for any other reason. A bootstrap process that does not stop within
a bounded time after `SIGTERM` must be killed. After a shutdown has begun, a pending restart must
not start bootstrap again.

#### SC-pj9c — The CLI is terminated by its supervisor

`zaytra dev` runs under a process manager, which sends `SIGTERM` to the CLI. The CLI stops
bootstrap, waits for it to exit and exits; no bootstrap process is left holding the project ports.

### BR-pj9e — Generated resolver types accept a database date

Code generation of a unit's GraphQL types must type a `DateTime` result as a string or a `Date`, so
a resolver can return the value a database driver reads; a `DateTime` input stays an ISO 8601
string.

#### SC-pj9e — A resolver returns a timestamp column

A project resolver of a field of type `DateTime!` returns the `createdAt` column that Drizzle reads
as a `Date`. The project type check passes without a conversion, and the API returns an ISO 8601
string.

### BR-pj8m — The local project starts with one database

The project config must default `shared.db.default.database` to `postgres` when `PGDATABASE` is
unset or empty. Compose must pass any override to the PostgreSQL image. The application, DBOS and
Workflow Control must use the same database by default. A developer must be able to select a
separately provisioned system database through `DBOS_DATABASE_URL`. The RustFS console port must be
optional. The generated configuration must expose the Conductor port for worker orchestration and
configure history retention under workflows. It must include a stable local workflow deployment ID
so a developer can start every role with the same configuration. Storage health checks and bucket
creation must reach their local targets directly even when HTTP proxies are configured.

#### SC-pj8m — First startup on a host with a proxy and an occupied console port

A developer creates a project and starts Compose with port 9001 in use. PostgreSQL uses `postgres`
without an initialization script. RustFS becomes healthy and the media bucket is created. Migrations
for both application and workflow data succeed in `postgres` with both unset and empty `PGDATABASE`.

#### SC-pj8r — The project chooses its own database name

A developer sets only `PGDATABASE=myapp` before the first Compose startup. PostgreSQL creates
`myapp`. Application migrations, Workflow Control migrations and DBOS at runtime use `myapp` without
a separate connection URL.

#### SC-pj8s — A developer selects a separate system database

The developer provisions a second database and sets `DBOS_DATABASE_URL` to its direct URL. Workflow
Control migrations, DBOS, runtime command windows and scheduled task buckets use that database.
Application data stays in the database selected by `PGDATABASE`. The environment override also
applies when the workflow URL field is absent, an empty string or a YAML key with no value. An
explicit nonempty URL in the configuration takes precedence.

### BR-pj8n — Shared SDL dependencies are available to each admin subgraph

Schema composition and service startup must supply the Federation import needed by the shared
`PageInfo` type and preserve the service's other imports without duplicating `@shareable`. Code
generation, subgraph export and the runtime must include each SDL file declared in
`graphql.admin.externalSdl` once, even when the file is also part of the shared or local schema.

#### SC-pj8n — A service uses only the shared shareable type

A service imports only `@key`. Both `zaytra schema build` and runtime schema loading succeed. When
the service also imports `@shareable`, both paths use its existing import. Without a Federation
link, a service using `@key` alongside the shared `PageInfo` gets both directives imported once.

#### SC-pj8u — A service references a type from an external SDL file

A service declares a scalar outside its schema directory and lists the file twice in
`graphql.admin.externalSdl`. A query field uses the scalar. Code generation, `zaytra schema build`
and the runtime all resolve the scalar and include its definition once.

### BR-pj8p — Build and startup errors identify the required correction

A failed type check must stop the build with a nonzero exit code and print the full compiler
diagnostics including file, position and error code. First-run instructions must build the project
before starting edge. A missing or stale generated service declaration must report the command to
rebuild it.

#### SC-pj8p — A service has a type error

A developer runs `zaytra build` with output redirected to a pipe. The build fails and the last type
mismatch is visible with its source location and TS2322 code.

#### SC-pj8q — Edge starts with a stale service declaration

A developer edits service sources after building. Edge refuses the stale declaration, reports
`npx zaytra build`, and starts after the developer rebuilds and restarts it.

### BR-a5px — The Admin server runs with isolated OAuth configuration

The project must declare the public Admin origin, platform issuer, internal IAM origin, resource and
client ID. Only the Admin server may receive the cookie keys, and only IAM and the server may
receive the client secret. The launcher must keep database credentials and unrelated service secrets
out of the Admin child. When the project declares an Ops origin, the Admin server also serves the
Ops console: only it may receive the Ops cookie keys, and only IAM and the Admin server may receive
the Ops client secret and the Ops gateway token. The Admin child also receives the variable that
names the Ops origin, because it rereads `zaytra.yml`, and the launcher must refuse to start when an
Ops secret or cookie key repeats Admin material. Without an Ops origin the Admin child receives no
Ops credential, and no child but the backend receives the Ops callback URLs.

#### SC-a5px — A project starts the Admin shell

The gateway receives business requests and the Admin server receives its own sign-in requests on the
same origin. The public configuration contains no OAuth secrets. A missing active key or one shared
with the client secret prevents startup. With `admin.ops`, the ingress sends a request for the Ops
host, in any spelling of that host, to the Admin server, which also resolves it as the Ops host.

### BR-op69 — Ops has an independent GraphQL surface

Discovery and composition must isolate Ops from Admin. A service can supply
`src/api/graphql-ops/schema`, a default resolver map and `graphql.ops.capabilities`. The CLI must
generate resolver types, the runtime binding, a distinct manifest entry, a supergraph and the
trusted service routes. Missing handlers or capabilities must prevent startup. Each Ops root must
have an owner, an access requirement and a signature in the Ops inventory. The IAM directory must
work without an organization or project selection.

#### SC-op69 — Compose IAM for Ops

A deployment with IAM and no Operations service exposes operator queries and mutations only on the
Ops API. Admin roots are absent from the Ops schema. The inventory matches every built-in root.
Rebuilding without any Ops subgraph removes the previous Ops schema and routes.
