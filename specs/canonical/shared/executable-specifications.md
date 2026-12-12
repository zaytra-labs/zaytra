---
id: "sx1s"
type: shared
title: Executable specifications in every Zaytra project
status: draft
owners:
  - cli
implementation:
  - packages/cli/src/specs/canonical.ts
  - packages/cli/src/specs/changes.ts
  - packages/cli/src/specs/distribution.ts
  - packages/cli/src/commands/specs.ts
  - packages/cli/src/commands/setup.ts
related:
  - "[[specs/canonical/shared/project-structure]]"
  - "[[specs/docs/architecture/executable-specifications]]"
  - "[[specs/docs/adrs/framework-distribution]]"
tags:
  - cli
  - specs
---

## Requirements

### BR-sx1a — The platform specs are delivered with the zaytra package

The `zaytra` package must contain `dist/specs/` with `specs/AGENTS.md`, `specs/docs/AGENTS.md`,
`specs/schema/`, every canonical spec of the framework and every document of `specs/docs/` whose
frontmatter has `distribution: public`, with the paths of the framework. Other documents must not be
delivered. A relation in the frontmatter of a delivered file that points to a file that is not
delivered must be dropped, and such a link in the text must become plain text, so every wiki link of
the delivered files resolves inside the package; the build must fail otherwise.

#### SC-sx2a — An internal document stays in the framework

The framework has a public architecture document and an internal one. The built package contains the
public document in `dist/specs/docs/` and does not contain the internal one.

#### SC-sx2h — A spec relates to an internal document

A platform spec lists an internal document in `related` and links it in its text. The delivered copy
has no `related` entry for it, the text keeps the label of the link, and after `zaytra specs sync`
every wiki link in `specs/system/` resolves.

### BR-sx1b — Sync writes the platform layer and the managed files

In a customer project `zaytra specs sync` must write `specs/AGENTS.md`, `specs/docs/AGENTS.md` and
`specs/schema/` equal to the installed `zaytra`, and its specs and public documents to
`specs/system/canonical/` and `specs/system/docs/` with every wiki link to `specs/canonical/` or
`specs/docs/` rewritten to `specs/system/canonical/` or `specs/system/docs/`, except links to
`specs/docs/AGENTS`, which stays at its path. A file in `specs/schema/` or `specs/system/` that the
installed `zaytra` does not deliver must be removed. In the framework the command must change
nothing.

#### SC-sx2b — Sync after an upgrade

The installed `zaytra` no longer delivers a spec that `specs/system/canonical/` still holds. The
developer runs `zaytra specs sync`; the spec is removed, and the include refs of the delivered specs
point into `specs/system/canonical/`.

### BR-sx1c — Validation covers both layers and the managed files

`zaytra specs validate` must check the specs of the project and the specs in `specs/system/` as two
layers in which spec, requirement and scenario IDs are unique. An include qualified with `zaytra:`
must resolve in `specs/system/`, and an unqualified include must resolve in the layer of the
including spec. In a customer project validation must fail when a managed file or a file in
`specs/system/` differs from the installed `zaytra`, and in the framework when `specs/system/` is
not empty, and when a wiki link in `specs/system/` does not resolve. Every path in `implementation`
of a project spec must exist, every service in `services/<name>/` and every App in `apps/<code>/`
must have a composition spec, and a public document must not link to a document that is not public.
A document that declares `distribution` in its frontmatter, in any YAML spelling, must contain the
line `distribution: public` exactly. An accepted spec must include only accepted specs of its own
layer; a platform spec in `specs/system/` may be included by an accepted project spec whatever its
status, because the project cannot change the lifecycle of the platform layer.

#### SC-sx2c — A project spec includes a platform contract

A customer spec with the ID `t9b6` includes `zaytra:t9b6`, the platform tenant isolation contract.
`zaytra specs validate` passes, and `zaytra specs compose t9b6` lists the platform requirements as
`zaytra:BR-<id>` marked read-only.

#### SC-sx2m — An accepted project spec includes a draft platform spec

A customer spec is `accepted` and includes `zaytra:t9b6`, which is `draft` in the installed
`zaytra`. `zaytra specs validate` passes. When the same spec also includes a `draft` spec of the
project, validation fails and names the included spec.

#### SC-sx2d — An edited platform rules file

The developer edits `specs/AGENTS.md` in a customer project. `zaytra specs validate` fails, names
the file and asks to run `zaytra specs sync`.

#### SC-sx2e — A service without a spec

A project has `services/billing/src/` and no `specs/canonical/services/billing/index.md`.
`zaytra specs validate` fails and names the missing composition spec.

### BR-sx1d — A behaviour change carries its spec

`zaytra specs check-changes` must fail when a file listed in the `implementation` of a project spec
changed and that spec did not, and when a changed service or App has no composition spec. It must
compare the staged change with `--staged`, the change `<base>...HEAD` with `--base`, and the working
tree otherwise, and it must read the specs and units from the same snapshot: the index, `HEAD` or
the working tree. With `--allow-unchanged` an implementation change without its spec must pass,
while a missing composition spec must still fail. `zaytra validate` must run `zaytra specs validate`
and this check in every project.

#### SC-sx2f — A commit changes code without its spec

A spec lists `services/billing/src/service.ts` in `implementation`. The developer stages a change to
that file without the spec and commits; the pre-commit hook fails and names the spec and the file.

#### SC-sx2i — A staged service without its staged spec

The developer stages `services/crm/src/service.ts` of a new service and leaves its new composition
spec unstaged. `zaytra specs check-changes --staged` fails and names the missing spec; after the
spec is staged it passes.

#### SC-sx2g — A refactoring with the opt-out

The same change runs with `--allow-unchanged`. The check passes and prints the spec it accepted
without a change.

### BR-sx1e — A fresh clone of a customer project is ready after installing

The `postinstall` script of a customer project must run `zaytra setup`, which writes the specs of
the installed `zaytra` into `specs/system/` when the project has `specs/`, without changing the
committed rules and schema, and sets `core.hooksPath` to `.githooks` only when the project directory
is the top level of its own git repository. In the same run it must write the agent skills of the
installed `zaytra` into `.claude/skills/` as `zaytra skills sync` does
([[specs/canonical/shared/project-structure]], BR-pj9f) and print the conflicts it reports. It must
not fail the installation, also when the installed `zaytra` delivers no skills. The CI workflow of
the project must run `zaytra specs sync --system-only` before `zaytra validate`, so a committed edit
to the rules or the schema still fails.

#### SC-sx2j — CI on a fresh clone

CI checks out a customer project, which has no `specs/system/` because it is ignored, installs the
dependencies and runs the workflow. `zaytra specs sync` writes the platform specs, and
`zaytra validate` passes.

#### SC-sx2k — A project inside another repository

The developer runs `zaytra create` inside an existing repository whose `core.hooksPath` is `.husky`.
No nested repository is created, `core.hooksPath` of the enclosing repository stays `.husky`, and
installing the project's dependencies does not change it.

#### SC-sx2l — A pull request edits the platform rules

A pull request of a customer project changes `specs/AGENTS.md`. CI installs the dependencies, runs
`zaytra specs sync --system-only` and `zaytra validate`; validation fails and names
`specs/AGENTS.md`.
