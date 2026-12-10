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

## `zaytra create <directory>`

```bash
npx zaytra create demo          # minimal template, dependency installation, codegen
npx zaytra create demo --no-install --zaytra file:../zaytra.tgz --cli file:../zaytra-cli.tgz
```

`npx zaytra` resolves to the `zaytra` package, whose `zaytra` bin (`src/bin/zaytra.ts`) runs
`@zaytra/cli` in the same process. Outside a project the CLI is the `@zaytra/cli` dependency of
`zaytra` (the same version). Inside a project both packages provide `node_modules/.bin/zaytra`, and
the package manager links either one; the `zaytra` bin first resolves `@zaytra/cli` from the working
directory, so both links run the project's CLI.

The template lives in `packages/cli/templates/project/`. `*.tmpl` files go through `{{name}}`
substitution; `_gitignore`, `_dockerignore` and `_env.example` are renamed to dotfiles. The command:

- writes `package.json`: `zaytra` and `@zaytra/cli` at the CLI version (or the specifiers passed via
  `--zaytra`/`--cli`), the required `zaytra` peers with ranges from its manifest, `typescript`,
  `eslint`, `@types/node`;
- writes `.env` from `.env.example` and appends local keys (Ed25519 admin context, application auth
  root key, SMTP encryption key), which are generated per project;
- for Yarn, writes `.yarnrc.yml` with `nodeLinker: node-modules`; for pnpm, `.npmrc` with
  `node-linker=hoisted`: the shell and the platform look up dependencies in a flat `node_modules`;
- after installation, runs `zaytra codegen`, `zaytra schema build`, `zaytra admin codegen`.

Installation requires npm 11 (`npx -y npm@11 install`): npm 10 from Node 22 loses nested
dependencies of the `better-auth` peer set.

The `docker-compose.yml` template starts PostgreSQL 18 (migrations use `uuidv7()`), Redis with a
REST API, RustFS (S3-compatible storage) and Mailpit; `docker/postgres/init.sql` creates the
`portal` and `zaytra_dbos` databases.

## `zaytra add`

```bash
zaytra add service billing [-r <runtime>]
zaytra add app crm
zaytra add admin billing --service billing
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

`zaytra` and `@zaytra/cli` are released under the same version.

```bash
yarn workspace zaytra release version 0.1.0-beta.0   # both versions + CHANGELOG.md section
yarn workspace zaytra release check                  # version equality and changelog section
```

`version` moves the `## Unreleased` entries in `CHANGELOG.md` into the version section. The
`.github/workflows/release.yml` workflow (manual trigger, dry-run by default) checks the version and
the absence of the `v<version>` tag, builds the packages, packs `zaytra` via `npm pack` and the CLI
via `yarn pack` (which replaces `workspace:` ranges), publishes both tarballs under the `beta`
dist-tag for prereleases and `latest` otherwise, then creates the tag.

The registry is set by the repository variable `ZAYTRA_REGISTRY_URL` (default GitHub Packages) and
the `NPM_TOKEN` secret. GitHub Packages accepts only the repository owner's scope
(`@zaytra-labs/*`), so the names `zaytra` and `@zaytra/cli` require a registry where this scope
belongs to the project.

## CI

- `changelog` (PR): a change to `packages/zaytra/api/*.api.md` without a change to `CHANGELOG.md` is
  an error. Whether the reports themselves are up to date is checked by
  `yarn workspace zaytra build` with `CI` set.
- `build-and-test`: after the package smoke test, tarballs are built, `zaytra create` creates a
  project outside the workspaces, `zaytra add` adds a service, an App and two admin modules, then
  npm 11 installs dependencies and `codegen`, `build`, `schema build`, `admin codegen`,
  `admin build`, `db migrate` are run.

E2E of a customer service through the gateway and running gateway scenarios with and without the
delegate patch (plan phase 8, tasks 2–3) are not enabled yet.
