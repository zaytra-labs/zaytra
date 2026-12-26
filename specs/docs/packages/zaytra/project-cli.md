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

- writes `package.json`: `zaytra` and `@zaytra/cli` at the CLI version (or the specifiers passed via
  `--zaytra`/`--cli`), the required `zaytra` peers with ranges from its manifest, `typescript`,
  `eslint`, `@types/node`;
- writes `.env` from `.env.example` and appends local keys (Ed25519 admin context, application auth
  root key, SMTP encryption key), which are generated per project;
- for Yarn, writes `.yarnrc.yml` with `nodeLinker: node-modules`; for pnpm, `.npmrc` with
  `node-linker=hoisted`: the shell and the platform look up dependencies in a flat `node_modules`;
- writes the specs layout (`specs/index.md`, `specs/canonical/`, `specs/docs/`), `AGENTS.md` that
  links `specs/AGENTS.md` and `specs/docs/AGENTS.md`, `CLAUDE.md` with `@AGENTS.md`,
  `.githooks/pre-commit` (`zaytra specs validate` and `zaytra specs check-changes --staged`) and
  `.github/workflows/validate.yml` (`zaytra specs sync --system-only`, then
  `zaytra validate --base origin/<base>`, `--allow-unchanged` with the `no-spec-change` label);
  `specs/system/` is in `.gitignore`;
- initialises git and sets `core.hooksPath` to `.githooks`; inside another repository it creates no
  nested repository and leaves that repository's configuration unchanged;
- sets `postinstall` to `zaytra setup`, which on every installation writes the platform specs into
  `specs/system/` (the committed rules and schema are left for `zaytra specs sync`) and sets the
  hook path when the project is the top level of its own repository, and never fails the
  installation;
- after installation, runs `zaytra specs sync`, `zaytra codegen`, `zaytra schema build`,
  `zaytra admin codegen`.

## `zaytra specs`

The same commands as in the framework monorepo (`specs/AGENTS.md`):

```bash
zaytra specs sync                     # rules, schema and platform specs of the installed zaytra
zaytra specs validate                 # project and platform layers, managed files
zaytra specs compose <spec-id>        # effective view; zaytra:<id> for a platform spec
zaytra specs check-changes [--staged | --base <ref>] [--allow-unchanged]
```

`zaytra specs sync` reads `dist/specs/` of the installed `zaytra` (written by its build from the
monorepo `specs/`: the rules, the schema, every canonical spec and the documents with
`distribution: public`). It writes `specs/AGENTS.md`, `specs/docs/AGENTS.md` and `specs/schema/`
unchanged and the specs and documents to `specs/system/` with their wiki links rewritten into the
system layer, and removes files the package no longer delivers. Links to documents that are not
delivered are dropped from the package by its build. `zaytra specs validate` fails while these files
differ from the installed `zaytra`. `zaytra validate` runs `specs validate` and
`specs check-changes` before the lint and type checks and accepts `--base`, `--staged` and
`--allow-unchanged`.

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
- `zaytra add service` and `zaytra add app` write a draft composition spec,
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

`zaytra` and `@zaytra/cli` are released with [Changesets](https://github.com/changesets/changesets)
and versioned independently; every other workspace is private and not versioned. `zaytra` depends on
the exact `@zaytra/cli` version, so a new CLI version also releases a new `zaytra` version (with a
link to the CLI release when only the dependency changes), while a change to `zaytra` alone releases
only `zaytra`.

```bash
yarn changeset                            # describe a change: .changeset/<name>.md
yarn changeset:check                      # validate the changeset files
yarn version:packages                     # versions, package changelogs and yarn.lock
yarn workspace zaytra release check       # CLI dependency and changelog sections
```

A pull request that changes the sources of a published package adds a changeset that names the
package with a `patch` or `minor` bump and user-facing text. `version:packages` raises the versions
of the named packages (and of `zaytra` when the CLI is raised), updates the `@zaytra/cli` dependency
of `zaytra`, moves the changeset texts into `packages/zaytra/CHANGELOG.md` and
`packages/cli/CHANGELOG.md` and deletes the changesets (in pre mode they stay and are listed in
`.changeset/pre.json`). The version wrapper captures the new entries in `releases/<version>.json`
and renders the root and package changelogs. The Changesets action uses each package section as its
GitHub release body. See the [release guide](../../../../scripts/releases/README.md).

While `.changeset/pre.json` is in `beta` mode (`changeset pre enter beta`), versions are
`x.y.z-beta.N`. `changeset pre exit` before the first stable release.

CI, Smoke and Specs run on pull requests. The `.github/workflows/release.yml` workflow starts
on qualifying pushes to `main` without waiting for another round of checks. It uses `changesets/action`.
With changesets on `main` it opens or updates the "Version packages" pull request. When that pull
request is merged, `yarn release:publish` (`release publish`) checks the packages whose version is
not on npm yet (`zaytra` depends on the current CLI version, the package changelog has entries for
the version), builds the packages, packs `zaytra` via `npm pack` and the CLI via `yarn pack` (which
replaces `workspace:` ranges), publishes those versions, `@zaytra/cli` first, under the `beta`
dist-tag for prereleases and `latest` otherwise, and creates the missing `zaytra@<version>` and
`@zaytra/cli@<version>` tags of released versions (those with a package changelog section); the
action pushes them and creates GitHub releases. If both versions are already on npm, nothing is
built or published, but missing tags and GitHub releases are still reported to the action, so a
rerun after an interrupted job finishes the release.

Only `zaytra-labs/zaytra` can publish from `main`. npm trusts `release.yml` through OIDC. The
`CHANGESETS_TOKEN` secret, when set, opens the "Version packages" pull request so its checks can
start automatically. Checks for pull requests opened with `GITHUB_TOKEN` may require approval.
The workflow verifies npm tags and GitHub releases before exporting the website artifact. Moving
an existing npm tag can require a separate npm credential.

## CI

- `Changeset Required` (PR): a change to the sources of `zaytra` or `@zaytra/cli` without a new
  changeset that names the package is an error (`scripts/validate-changesets.mjs`). Changesets
  already released in pre mode (listed in `.changeset/pre.json`) do not count. A source is any file
  whose content ends up in the package tarball, directly or through the build: for `zaytra` the
  services, Apps, internal packages, DBOS, admin locales, `infra/federation` and the admin shell,
  for `@zaytra/cli` everything in `packages/cli` and `deploy/framework`, for both the internal
  `@zaytra/*` packages that `packages/cli/src` imports directly or through other internal packages
  (the CLI bundles them), and for either one the root `LICENSE` and
  `packages/zaytra/scripts/release.ts`. Tests, fixtures, documentation and lint, format and test
  configuration are not sources. `packages/zaytra/api/*.api.md` counts as a source of `zaytra`.
  Whether the API reports themselves are up to date is checked by `yarn workspace zaytra build` with
  `CI` set.
- `build-and-test`: after the package smoke test, tarballs are built, `zaytra create` creates a
  project outside the workspaces, `zaytra add` adds a service, an App and two admin modules, then
  npm 11 installs dependencies and `codegen`, `build`, `schema build`, `admin codegen`,
  `admin build`, `db migrate` are run.

E2E of a customer service through the gateway and running gateway scenarios with and without the
delegate patch (plan phase 8, tasks 2–3) are not enabled yet.
