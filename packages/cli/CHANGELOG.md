# @zaytra/cli

## 0.1.0-beta.10

### Breaking changes

- The platform, CLI and newly generated projects require Node.js 22.x from 22.23.5, 24.x from
  24.11.0 or 26 and newer.
- The official DBOS SDK and Drizzle adapter 5.9.0 replace the embedded runtime. The Workflow Control
  service, Health and Runs pages in Ops, built-in Conductor server, queue pause and wake APIs, batch
  polling settings and release-on-start deduplication option have been removed. Other live replicas
  do not automatically take over work assigned to an absent executor.
- Service and App database results now preserve PostgreSQL microseconds as strings, including
  timestamp arrays and workflow transactions. GraphQL `DateTime` returns UTC with three fractional
  digits and requires an explicit offset on input. Resolvers returning a JavaScript `Date` fail
  validation. Date-only and local timestamp filters use `StringFilter`. Cursor keys retain
  microseconds.
- The platform reads IAM and App installation data directly and removes the tag-based cache, the
  `zaytra/cache` entry point, cache decorators and broker cache envelopes. The CLI no longer creates
  the cache schema.

### Upgrade notes

- Review the [upgrade guide](https://github.com/zaytra-labs/zaytra/blob/main/UPGRADING.md) before
  connecting to storage. Update Node.js in your project, build environment and runtime image. For
  the quickstart, use Node.js 24.x from 24.11.0 with npm 11.
- Drain pending workflows before stopping the old executors. Use a fresh workflow database. Give
  each concurrent runtime replica a distinct, stable `global.instance` or `ZAYTRA_EXECUTOR_SLOT`.
  Restart each interrupted slot with the same application version to recover its work. Swarm uses
  the replica slot automatically. Remove `workflow-control` from services and runtime assignments.
  Remove `workflows.workflow_control_database_pool_size`. Keep the workflow admission secret. Allow
  direct database connections for executors even when clients use a transaction pooler.
- Remove the `cache` section from project configuration and replace cached loaders with
  request-scoped DataLoaders. Set `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` for IAM
  rate limiting outside sandbox environments.
- Upgrade both packages together. Use the temporal builders and parameter helpers from
  `zaytra/drizzle`. Pass row types to `AppQueryClient.query` when using a host transaction. Update
  App row types to accept six fractional digits from the database. Run `npx zaytra codegen`,
  `npx zaytra build` and `npx zaytra schema build`, then regenerate clients and restart pagination.
  Apply `npx zaytra db migrate` before starting Media workers. Roll out the gateway, services, Apps
  and workers together. No timestamp backfill is required.

### Security

- The CLI uses Rspack's built-in Module Federation plugin and the Admin shell loads the runtime
  directly. This removes the unused declaration plugin that pinned `ws` to 8.23.1. Existing project
  modules keep the same manifest and shared library contract.

### Fixed

- Media can recover an expired deletion after workflow history is removed. Every storage retry checks
  the current claim. A file stays protected from restore while the storage outcome is uncertain. App
  schedules retain their generation across database time zone changes.
- The CLI can start outside a platform project. Installing `@zaytra/cli` alone now provides the
  validation libraries imported by its bundled event contracts.

## 0.1.0-beta.9

### Upgrade notes

- Remove `zaytra skills sync` from your scripts. Skills written by an earlier version stay in the
  project and are no longer updated. Delete the files listed in `.claude/skills/.zaytra-skills.json`
  and the record itself, then remove both `.claude/skills/` entries from `.gitignore` and the "Agent
  skills" section from `AGENTS.md`.

### Changed

- Run `npx zaytra env init` after cloning a project to create missing local development keys.
- Build and dev commands identify conflicting workflow classes and invalid queue partitions.
  Workflow admission errors include the reason across runtimes, and invitations explain the verified
  email requirement.
- Admin modules can check user permissions with `usePermission`. Confirmation dialogs keep module
  translations, and explicit root navigation links match only the module home page.

### Removed

- The `zaytra` package no longer delivers agent skills, and the `zaytra skills sync` command is
  removed. Installing dependencies writes nothing to `.claude/skills/`, and `zaytra create` no longer
  mentions skills in `AGENTS.md` or `.gitignore`.

## 0.1.0-beta.8

### Breaking changes

- Spec status is optional. Remove `draft` and `accepted`. Use `zaytra specs record-results <directory>`
  to derive statuses from test reports. A new `verified`, `failed` or `degraded` status requires
  matching results during full validation. For structural checks alone, use `--structure-only`
  with `zaytra specs validate` or `zaytra specs check-changes`.
- Replace `--allow-unchanged` and the `no-spec-change` label with a commit message line of the
  form `Spec-Unchanged: <spec-id> - <reason>` when an implementation change preserves behavior.
  Keep these lines when squashing commits.
- Deployment profiles reject `iamPlatformProviderReady` and unused secret bindings. Bind
  `IAM_APPLICATION_AUTH_ROOT_KEYS` to each IAM runtime and set
  `env.IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION`. Each enabled App in staging or production
  needs an `approval` that identifies its owner, supplier, version and data use.

### Upgrade notes

- Run `zaytra specs sync` and `zaytra skills sync`. Rename Playwright tests to
  `e2e/**/*.spec.ts` and update path filters. Move the staged spec check from `pre-commit` to
  an executable `commit-msg` hook. Run `zaytra specs check-changes --staged --message "$1"`
  there and pass `--results <directory>` when recording test outcomes.
- Remove the Workflow Control Admin port and `WORKFLOW_CONTROL_API_KEY`. Move retention settings
  to `workflows.history_retention_seconds` and `workflows.history_retention_batch_size`.
  Keep a scheduler running for cleanup.
- Update service resolvers to bind an owner class and explicit method names with `ApolloQuery`
  and `ApolloMutation`. Remove `SubscriptionResolver` registrations. Run `zaytra codegen`,
  `zaytra build` and `zaytra schema build` before rebuilding clients and Admin extensions.

### Added

- Use `zaytra test inventory` to list GraphQL operations, HTTP endpoints, workflows, schedules
  and App capabilities. Generate disabled test templates with `zaytra test scaffold`.
- `zaytra test coverage` and `zaytra test check` distinguish declared links, observed calls and
  passing tests. Use `--ui` for browser scenarios and `--results <directory>` to combine Jest,
  Vitest and Node.js results with Playwright reports. A failure takes precedence over a pass.
  Use `zaytra test check --static` to check links before running tests.
- Set `IAM_OPERATOR_ID` and run `zaytra iam bootstrap-owner --user-id <verified-platform-user-id>`
  once to assign the first instance Owner. Use `zaytra iam rotate-keys --from <version> --to <version>`
  to move stored IAM credentials to the active root key.

### Improved

- New projects start with separate `.env` and `.env.admin` files and use `postgres` as the
  default database. Override it with `PGDATABASE` or set `DBOS_DATABASE_URL` for separate
  workflow storage.
- Schema builds now include external SDL files used by code generation and the runtime.
  Set `ZAYTRA_SUPERGRAPH_FILE` to run multiple deployments from one project. Build failures
  retain full TypeScript diagnostics when output is piped.

### Fixed

- Admin pages generated for services and Apps now read the project name through
  `useProjectContext()` and type-check against Admin SDK 4.
- Update Rspack to 2.3.7 to include the patched HTTP proxy middleware.

## 0.1.0-beta.7

### Upgrade notes

- Add `.claude/skills/zaytra-*/` and `.claude/skills/.zaytra-skills.json` to `.gitignore` and run
  `npm install` (or `npx zaytra skills sync`) to get the skills in an existing project.

### Added

- The `zaytra` package delivers agent skills for coding agents in `dist/skills/`: `zaytra-saas-app`,
  `zaytra-service`, `zaytra-admin-module`, `zaytra-public-http`, `zaytra-notifications` and
  `zaytra-smoke-testing`. The new `zaytra skills sync` command writes them into `.claude/skills/` of a
  customer project and records what it wrote in `.claude/skills/.zaytra-skills.json`. It replaces or
  removes only recorded files, so the project's own skills are never changed; a project file at a
  delivered path is kept and reported as a conflict. The `postinstall` script (`zaytra setup`) runs
  it, so every install or upgrade, including the one in `zaytra create`, brings the skills of the
  installed version.

## 0.1.0-beta.6

### Improved

- Release notes now group changes by category and put upgrade instructions first. The root changelog
  covers both packages and links to their individual releases.

## 0.1.0-beta.5

### Patch Changes

- 8ba5ce1: Both npm packages link to zaytra.com and explain how to start the backend, GraphQL
  gateway and admin panel.

## 0.1.0-beta.4

### Patch Changes

- 9781b1b: - `zaytra dev` stops bootstrap on `SIGTERM` and `SIGHUP` as well as `SIGINT`, kills it if
  it does not stop within 10 seconds, and does not leave it running when the CLI exits.
  - Generated resolver types accept a `Date` for a `DateTime` result.
  - `zaytra add admin` installs every library the shell shares with modules, including
    `react-hook-form`, `ag-grid-community` and `ag-grid-react`, so `DataGrid<T>` column callbacks
    get the row type.
  - `zaytra specs validate` lets an accepted project spec include a draft platform spec.
- 9781b1b: The bundled platform packages reject a Global ID type that two services declare and name
  the service whose Global ID code is invalid or taken.
- 9781b1b: `ServiceWorkflow` and `ServiceAggregateUpdateWorkflow` expose `this.config`, like the
  other base classes of a service. The generated `#service` types `this.config` from the `config`
  schema of the service.

## 0.1.0-beta.3

### Patch Changes

- 5046e7c: `zaytra create` and the project README show how to start the admin gateway and the admin
  panel (`ZAYTRA_MODE=edge npx zaytra-runtime`) next to `zaytra dev`.
- 5046e7c: Releases move the `latest` dist-tag to a new prerelease while the package has no stable
  version, so `npx zaytra create` and `npm install zaytra` install the current beta instead of the
  first one.

## 0.1.0-beta.2

### Minor Changes

- 5b32c8e: Executable specifications work in customer projects exactly as in the framework. The
  `zaytra specs` commands are available in every project: `specs sync` writes the rules, the schema
  and the platform specs of the installed `zaytra` into `specs/` (platform specs and public
  documentation go to the read-only `specs/system/`), `specs validate` checks the project and
  platform layers, `zaytra:` references, `implementation` paths, a composition spec for every
  service and App, and fails when the managed files differ from the installed `zaytra`,
  `specs compose` shows platform requirements as `zaytra:BR-<id>`, and `specs check-changes` fails
  when an implementation file changed without its spec. `zaytra validate` runs the spec checks and
  accepts `--base`, `--staged` and `--allow-unchanged`. `zaytra create` writes `specs/`,
  `AGENTS.md`, `CLAUDE.md`, the pre-commit hook in `.githooks/` and the CI workflow running
  `zaytra validate` after `specs sync --system-only` and `codegen`, and initialises git unless the
  directory is inside another repository. The project's `postinstall` runs the new `zaytra setup`,
  which writes `specs/system/` after every installation and activates the hook only in the project's
  own repository. `zaytra add service` and `zaytra add app` write a draft composition spec.

### Patch Changes

- 5b32c8e: `@zaytra/cli` is versioned independently of `zaytra`. The CLI warns when the installed
  `zaytra` requires another CLI version, and `zaytra create` writes the `zaytra` version that was
  run together with the CLI version it requires.
- 5b32c8e: `zaytra create` writes `engines.node` `>=22.18`, matching the packages. `zaytra dev` no
  longer prints a metrics address that nothing listens on.
- 5b32c8e: The package manifest declares `repository`, `homepage` and `bugs`; test fixtures are no
  longer packed.
- 5b32c8e: `zaytra db migrate` stops with a clear error on PostgreSQL older than 18, which lacks the
  built-in `uuidv7()` used by platform migrations.
- 5b32c8e: The project template runs RustFS for S3-compatible storage and creates the `media` bucket
  with the AWS CLI: MinIO no longer publishes the `minio/minio` and `minio/mc` images. Data lives in
  the `s3-data` volume.
