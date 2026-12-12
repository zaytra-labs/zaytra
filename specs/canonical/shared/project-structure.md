---
id: "pj7s"
type: shared
title: Structure of the client project and its units
status: draft
owners:
  - cli
related:
  - "[[specs/canonical/shared/runtime-service-composition]]"
  - "[[specs/canonical/services/apps/app-discovery]]"
  - "[[specs/docs/adrs/framework-distribution]]"
implementation:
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

A developer of a client project creates `services/billing/src/runtime.ts` and runs `zaytra build`
from a nested project directory. The CLI builds `billing` into `.zaytra/build/services/billing/` and
records it in `.zaytra/build/project.json` without requiring build configuration files.

#### SC-pj7b — A directory without a unit marker

`services/` contains a `notes/` directory without `src/runtime.ts`. The CLI does not treat it as a
service and does not build it.

### BR-pj7c — Project unit names do not coincide with platform names

A service or App of a client project must not have the name of a service or App of the installed
platform. The CLI must reject such a unit before the build and name the directories that need to be
renamed.

#### SC-pj7c — A project service repeats the name of a platform service

The client project contains `services/iam/src/runtime.ts`, and the platform ships the `iam` service.
`zaytra build` fails with an error that names `services/iam` and builds nothing.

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
instance per process must not be bundled into the unit bundle.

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

A new project has a `billing` service and a `crm` App, and the developer runs
`zaytra build -s billing`. The build succeeds, the project manifest contains `billing`, and a
warning names the unbuilt `crm`.

### BR-pj7i — Project migrations are applied from an up-to-date build

`zaytra db migrate` in a client project must apply the migrations of all project units after the
platform ones. If the project manifest is missing, does not contain a discovered unit, or is older
than the unit's migration files, the command must first rebuild the project units.

#### SC-pj7i — A service added after the first build

After `zaytra build`, the developer adds a `billing` service with migrations and immediately runs
`zaytra db migrate`. The command rebuilds the units, and the `billing` migrations are applied.

### BR-pj7j — Project E2E scenarios are found by convention

`zaytra e2e test` must run the project's Playwright scenarios `e2e/**/*.e2e.ts` without its own
configuration file, targeting the admin gateway from the project configuration. `zaytra e2e codegen`
must generate operation types for `e2e/**/*.graphql` from the project supergraph.

#### SC-pj7j — A scenario without Playwright configuration

The project has `e2e/billing.e2e.ts` and `@playwright/test` in devDependencies, but no Playwright
configuration. `zaytra e2e test` runs the scenario with the admin gateway address from `zaytra.yml`.

### BR-pj8a — A new project is created with a single command

`npx zaytra create <directory>` must run on a machine where no Zaytra package is installed: the
published `zaytra` package must provide the `zaytra` command, which runs the `@zaytra/cli` version
it depends on. The command must create a client project only in a nonexistent or empty directory and
write a fixed structure: `package.json` with the `zaytra` version that was run, the `@zaytra/cli`
version it depends on and the required peer dependencies of `zaytra`, `zaytra.yml`, `.env.example`,
`.env`, local development infrastructure, an image `Dockerfile`, and a deployment profile. `.env`
must contain keys generated for this project without which the platform does not start, and the
values from `.env.example` must be preserved. After dependencies are installed, the project must
pass `zaytra codegen`, `zaytra db migrate`, and `zaytra dev` without manual preparation.

#### SC-pj8a — Creating a project in a new directory

On a machine without Zaytra packages, the developer runs `npx zaytra create demo`. The `demo/`
directory gets `package.json` with identical versions of `zaytra` and `@zaytra/cli`, `zaytra.yml`,
`docker-compose.yml`, `Dockerfile`, `deploy/stage.yml`, and `.env` with the admin context signing
key, the application auth root key, and the SMTP credentials encryption key.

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

In a new project, the developer runs `zaytra add service billing`, then
`zaytra add service crm-sync`. In `zaytra.yml`, `billing` gets port `10100` and `crm-sync` gets
`10101`, both inherit the database parameters from the shared anchor and are listed in the runtime
from `global.runtime`; the file comments are preserved, and the database schema of `crm-sync` is
named `crm_sync`.

#### SC-pj8d — A name not in kebab-case

The developer runs `zaytra add service Billing`. The command fails with a name format error and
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
`specs/docs/AGENTS.md`, a `CLAUDE.md` that imports `AGENTS.md`, a pre-commit hook in
`.githooks/pre-commit` that runs `zaytra specs validate` and `zaytra specs check-changes --staged`,
and a CI workflow that runs `zaytra validate` on every pull request with the base branch as
`--base`. `specs/system/` must be ignored by git. Outside a git repository, the project must become
one with `core.hooksPath` set to `.githooks`; inside another repository, neither a nested repository
nor a change to that repository's configuration is allowed. After dependencies are installed,
`zaytra create` must run `zaytra specs sync`, so the project passes `zaytra specs validate` without
manual preparation.

#### SC-pj9a — Specs of a new project

The developer runs `npx zaytra create demo`. `demo/` gets `specs/index.md`, `AGENTS.md`, `CLAUDE.md`
with the single line `@AGENTS.md`, an executable `.githooks/pre-commit` and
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

#### SC-pj9g — A skill without the customer-project scope

A framework developer adds `packages/zaytra/skills/zaytra-reports/SKILL.md` whose description does
not say that it applies only to customer projects. The `zaytra` package build fails and names the
file and the missing statement.

### BR-pj9b — The unit generator adds a draft composition spec

`zaytra add service <name>` and `zaytra add app <code>` must write a draft composition spec to
`specs/canonical/services/<name>/index.md` or `specs/canonical/apps/<code>/index.md` with an ID that
is free in the project layer and the entry file of the unit in `implementation`, unless the spec
already exists.

#### SC-pj9b — A new service has its spec

In a new project the developer runs `zaytra add service billing`.
`specs/canonical/services/billing/index.md` appears with the status `draft` and
`services/billing/src/service.ts` in `implementation`, and `zaytra specs validate` passes.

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
