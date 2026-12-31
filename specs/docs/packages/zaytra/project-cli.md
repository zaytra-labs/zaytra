---
tags:
  - distribution
  - cli
  - scaffolding
  - release
---

# Customer project: `zaytra create`, `zaytra add`, image and release

`@zaytra/cli` commands for the customer project lifecycle. Normative rules:
[[specs/canonical/shared/project-structure]] (BR-pj8a–BR-pj8e) and
[[specs/canonical/shared/deployment-artifacts]] (BR-dp8a); distribution decisions:
[[specs/docs/adrs/framework-distribution]].

## `zaytra env init`

After installing dependencies in a fresh clone, run `npx zaytra env init` before starting local
infrastructure. It creates missing `.env` and `.env.admin` files using the same generator as
`create`. Existing files stay private and unchanged. Restore the original secrets before using an
existing database with encrypted data. Initialization does not recover old keys.

## `zaytra create <directory>`

```bash
npx zaytra create demo          # minimal template, dependency installation, codegen
npx zaytra create demo --no-install --zaytra file:../zaytra.tgz --cli file:../zaytra-cli.tgz
```

`npx zaytra` resolves to the `zaytra` package, whose `zaytra` bin (`src/bin/zaytra.ts`) runs
`@zaytra/cli` in the same process. Outside a project the CLI is the `@zaytra/cli` dependency of
`zaytra` (the exact version `zaytra` depends on). The `zaytra` bin passes the path of its manifest
in `ZAYTRA_PACKAGE_JSON`, so `zaytra create` writes the `zaytra` version that was run, and the CLI
version it requires; run as `npx @zaytra/cli`, the CLI uses the `zaytra` manifest it was built with.
Inside a project both packages provide `node_modules/.bin/zaytra`, and the package manager links
either one; the `zaytra` bin first resolves `@zaytra/cli` from the working directory, so both links
run the project's CLI.

The template lives in `packages/cli/templates/project/`. `*.tmpl` files go through `{{name}}`
substitution; `_gitignore`, `_dockerignore`, `_env.example`, `_githooks` and `_github` are renamed
to dotfiles, and the executable bit of a template file is kept. The command:

- writes `package.json`: `zaytra` and `@zaytra/cli` at their respective versions (or the specifiers
  passed via `--zaytra`/`--cli`), the required `zaytra` peers with ranges from its manifest,
  `typescript`, `eslint`, `@types/node`;
- writes `.env` from `.env.example` and appends local keys (Ed25519 admin context, application auth
  root key, SMTP encryption key). IAM and Admin share the client secret. Only `.env.admin` holds the
  Admin cookie keys;
- for Yarn, writes `.yarnrc.yml` with `nodeLinker: node-modules`; for pnpm, `.npmrc` with
  `node-linker=hoisted`: the shell and the platform look up dependencies in a flat `node_modules`;
- writes the specs layout (`specs/index.md`, `specs/canonical/`, `specs/docs/`), `AGENTS.md` that
  links `specs/AGENTS.md` and `specs/docs/AGENTS.md`, `CLAUDE.md` with `@AGENTS.md`,
  `.githooks/pre-commit` (`zaytra specs validate`), `.githooks/commit-msg`
  (`zaytra specs check-changes --staged` with the commit message) and
  `.github/workflows/validate.yml` (`zaytra specs sync --system-only`, then
  `zaytra validate --base origin/<base>`); `specs/system/` is in `.gitignore`;
- initialises git and sets `core.hooksPath` to `.githooks`; inside another repository it creates no
  nested repository and leaves that repository's configuration unchanged;
- sets `postinstall` to `zaytra setup`, which on every installation writes the platform specs into
  `specs/system/` (the committed rules and schema are left for `zaytra specs sync`) and sets the
  hook path when the project is the top level of its own repository, and never fails the
  installation;
- after installation, runs `zaytra specs sync`, `zaytra codegen`, `zaytra schema build`,
  `zaytra admin codegen`.

## `zaytra specs`

New specs need no `status` or tests. `zaytra specs record-results` sets `verified` (all own
scenarios passed), `failed` (never verified) or `degraded` (regression) from the JSON reports of
Jest, Vitest, Node.js and the E2E suite. Local checks require `--results` for status changes and
test links for `verified`. CI checks structure and implementation changes without checking statuses.
The client Playwright runner discovers `e2e/**/*.spec.ts`. A retired contract keeps `retired`.

The same commands as in the framework monorepo (`specs/AGENTS.md`):

```bash
zaytra specs sync                     # rules, schema and platform specs of the installed zaytra
zaytra specs validate                 # project and platform layers, managed files
zaytra specs compose <spec-id>        # effective view; zaytra:<id> for a platform spec
zaytra specs check-changes [--staged [--message <file>] | --base <ref>] [--results <directory>]
zaytra specs record-results <directory>
```

`zaytra specs sync` reads `dist/specs/` of the installed `zaytra` (written by its build from the
monorepo `specs/`: the rules, the schema, every canonical spec and the documents with
`distribution: public`). It writes `specs/AGENTS.md`, `specs/docs/AGENTS.md` and `specs/schema/`
unchanged and the specs and documents to `specs/system/` with their wiki links rewritten into the
system layer, and removes files the package no longer delivers. Links to documents that are not
delivered are dropped from the package by its build. `zaytra specs validate` fails while these files
differ from the installed `zaytra`. `zaytra validate` runs `specs validate` and
`specs check-changes` before the lint and type checks and accepts `--base` and `--staged`. A commit
that changes an implementation file but not the behaviour records it in the last paragraph of its
message with `Spec-Unchanged: <spec-id> - <reason>`.

The generated project takes its Node.js engine range from the platform manifest. Use Node.js 24.x
from 24.11.0, 22.x from 22.23.5 or 26 and newer. For npm installations, use npm 11. npm 10 from
Node.js 22 loses nested dependencies of the `better-auth` peer set.

The `docker-compose.yml` template starts PostgreSQL 18 (migrations use `uuidv7()`), Redis with a
REST API, RustFS (S3-compatible storage) and Mailpit. The project config defaults to `postgres`.
Compose passes an optional `PGDATABASE` override to `POSTGRES_DB`. DBOS shares it unless the
developer provisions a separate database and sets `DBOS_DATABASE_URL`. Only the RustFS API port is
published by default.

## `zaytra add`

```bash
zaytra add service reports [-r <runtime>]
zaytra add app crm
zaytra add admin reports --service reports
zaytra add admin --app crm
```

Unit templates are in `packages/cli/templates/units/{service,app,admin}/`; the `__name__` path
segment is replaced with the unit name. The generators work only in a customer project: in the
framework monorepo, platform units are written by hand.

- The name is kebab-case. `Name` (PascalCase), `nameCamel`, `name_` (DB schema) and `title` are
  derived from it.
- Platform service and App names are taken from the manifest of the installed `zaytra`; project
  names are taken from the directory structure. A collision, an existing directory or an entry in
  `zaytra.yml` is an error before any files are written.
- `zaytra.yml` is edited via the YAML Document API: comments, anchors and merge keys are preserved.
  A service gets `ports.admin_graphql` — the first free port starting at `10100` (the platform range
  is below it), `db` with `<<: *db_default` and a line in `runtimes.<global.runtime>.services`. An
  App is added to `services.apps.applications.<code>`.
- Packages imported by the template code are added to `package.json` with ranges from the `zaytra`
  manifest; declared versions are not changed (BR-pj7g).
- `zaytra add service` and `zaytra add app` write a composition spec without a status,
  `specs/canonical/services/<name>/index.md` or `specs/canonical/apps/<code>/index.md`, with a free
  ID and the unit entry in `implementation` (BR-pj9b).

The service template is a NestJS module with explicit `@Inject` (D14), a Drizzle schema
`pgSchema("<name_>")`, a schema migration, an Admin subgraph on Fastify + Apollo with the standard
admin context and `/healthz`. The template SDL imports `@shareable` because the shared
`foundation.graphql` uses it.

## `zaytra build --image`

```bash
zaytra build --image [--tag ghcr.io/acme/demo:1.0.0] [--config zaytra.stage.yml]
```

Runs `docker build` with the project's `Dockerfile` and `--build-arg ZAYTRA_CONFIG=<config>`. The
image builds the project (`codegen`, `build`, `admin build`, `schema build --config`), installs
production dependencies separately and runs `node node_modules/zaytra/dist/bin/runtime.js`; the mode
is set by `ZAYTRA_MODE`. The default tag is `<name>:<version>` from `package.json`.

## `zaytra deploy generate` in a customer project

The generator detects where it is running: next to `deploy/framework/` (monorepo) or from the
installed package. On the customer side, stack file processes use `node_modules/zaytra/dist` and
`node_modules/@zaytra/cli/dist/cli.js`, while the launcher, `swarm-collector.mjs` and
`OBSERVABILITY.md` are taken from `dist/deploy-framework/` of the CLI package (copied when it is
built). In both images the gateway reads `.zaytra/build/supergraph-admin.graphql`. The supergraph is
checked against endpoints only for the canonical monorepo config.

## Package release

Changesets versions `zaytra`, `@zaytra/cli` and `@zaytra/auth` independently. The platform pins the
CLI exactly and bundles the authentication components in Admin. Include the platform in any
authentication changeset. Run `yarn changeset:check`, `yarn changelog:check` and
`yarn changelog:test` locally. See the [release guide](../../../../scripts/releases/README.md) for
publication.

CI, Smoke and Specs run on public pull requests. Only the public repository runs the release job,
which starts on main without waiting for checks. The version PR updates the package versions, CLI
pin, lockfile, manifests and changelogs. In beta mode `.changeset/pre.json` records the retained
notes already consumed. Before publishing, the job verifies the public pull request results and
generates a bill of materials for each candidate archive. It uses OIDC, creates missing release
tags, records package evidence and verifies the website feed.

## CI

- `Changeset Required` (PR): a change to the sources of `zaytra`, `@zaytra/auth` or `@zaytra/cli`
  without a new changeset that names the package is an error (`scripts/validate-changesets.mjs`).
  Changesets already released in pre mode (listed in `.changeset/pre.json`) do not count. A source
  is any file whose content ends up in the package tarball, directly or through the build: for
  `zaytra` the services, Apps, internal packages, DBOS, admin locales, `infra/federation` and the
  admin shell, for `@zaytra/cli` everything in `packages/cli` and `deploy/framework`, for both the
  internal `@zaytra/*` packages that `packages/cli/src` imports directly or through other internal
  packages (the CLI bundles them), and for either one the root `LICENSE` and
  `packages/zaytra/scripts/release.ts`. Package READMEs, templates and distributed specs count.
  Tests and fixtures are excluded. `packages/zaytra/api/*.api.md` counts as a source of `zaytra`.
  Whether the API reports themselves are up to date is checked by `yarn workspace zaytra build` with
  `CI` set.
- `build-and-test`: after the package smoke test, tarballs are built, `zaytra create` creates a
  project outside the workspaces, `zaytra add` adds a service, an App and two admin modules, then
  npm 11 installs dependencies and `codegen`, `build`, `schema build`, `admin codegen`,
  `admin build`, `db migrate` are run.

The [client smoke test](../../../../scripts/smoke-client-project.mjs) exercises the gateway and
Admin with a generated project.
