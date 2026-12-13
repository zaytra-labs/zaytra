# @zaytra/cli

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
