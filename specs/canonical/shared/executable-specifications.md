---
id: "sx1s"
type: shared
title: Executable specifications in every Zaytra project
owners:
  - cli
implementation:
  - packages/cli/src/specs/canonical.ts
  - packages/cli/src/specs/test-links.ts
  - packages/cli/src/specs/changes.ts
  - packages/cli/src/specs/statuses.ts
  - packages/cli/src/specs/distribution.ts
  - packages/cli/src/commands/specs.ts
  - packages/cli/src/commands/setup.ts
  - scripts/spec-results.mjs
  - scripts/releases/pr-runs.mjs
  - .github/workflows/spec-statuses.yml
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
line `distribution: public` exactly. Verification status must not constrain includes within a layer
or across layers.

#### SC-sx2c — A project spec includes a platform contract

A customer spec with the ID `t9b6` includes `zaytra:t9b6`, the platform tenant isolation contract.
`zaytra specs validate` passes, and `zaytra specs compose t9b6` lists the platform requirements as
`zaytra:BR-<id>` marked read-only.

#### SC-sx2m — Includes have independent verification results

A verified customer spec with links for its own scenarios includes an unmarked platform spec and a
failed project spec. Validation passes and composition still returns all their requirements.

#### SC-sx2d — An edited platform rules file

The developer edits `specs/AGENTS.md` in a customer project. `zaytra specs validate` fails, names
the file and asks to run `zaytra specs sync`.

#### SC-sx2e — A service without a spec

A project has `services/billing/src/` and no `specs/canonical/services/billing/index.md`.
`zaytra specs validate` fails and names the missing composition spec.

### BR-sx1d — A behaviour change carries its spec

`zaytra specs check-changes` must fail when a file listed in the `implementation` of a project spec
changed and neither that spec changed nor a commit recorded why it stays as it is, and when a
changed service or App has no composition spec. A commit records it with the trailer
`Spec-Unchanged: <spec-id> - <reason>`; a line without a reason must not count. The reason must
cover the changes of its commit and of the earlier commits of the branch, and must not cover a later
change to the same file. The check must print the recorded reasons, and no option may accept a
change without a reason. It must compare the staged change with `--staged`, the change
`<base>...HEAD` with `--base`, and the working tree otherwise, and it must read the specs and units
from the same snapshot: the index, `HEAD` or the working tree. With `--staged` the reasons must come
from the commit message in the file given by `--message`, and with `--base` from the commits
`<base>..HEAD`. A recorded reason must not replace a missing composition spec. A staged merge must
pass, because its commits were checked on their own. `zaytra validate` must run
`zaytra specs validate` and this check in every project.

#### SC-sx2f — A commit changes code without its spec

A spec lists `services/billing/src/service.ts` in `implementation`. The developer stages a change to
that file without the spec and commits; the commit-msg hook fails, names the spec and the file, and
prints the trailer that the message can record.

#### SC-sx2i — A staged service without its staged spec

The developer stages `services/crm/src/service.ts` of a new service and leaves its new composition
spec unstaged. `zaytra specs check-changes --staged` fails and names the missing spec; after the
spec is staged it passes.

#### SC-sx2g — A refactoring with a recorded reason

The message of the same commit ends with `Spec-Unchanged: bill - only comments were added`, where
`bill` is the ID of the spec. The hook and the check of the pull request pass and print the spec
with the reason.

#### SC-sx2s — A later change needs its own reason

A second commit of the branch changes the same file and records nothing. The check of the pull
request fails and names the file, although the first commit recorded a reason. After a further
commit with a reason it passes.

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

### BR-sx1g — A status comes from test results, not from an edit

`zaytra specs record-results <directory>` must set the status of every project spec from the JSON
reports in the directory, including Jest, Vitest, Node.js and the E2E suite. It must accept both
`fullName` and `title` in assertion results. It must set `verified` when every own scenario has a
passed and no failed test, and, after a failed test, `degraded` for a spec that was `verified` or
`degraded` and `failed` otherwise. A test file that did not load fails the scenarios it names. A
skipped or missing test is no result: without a failure the status must stay, and a run marked as
incomplete must not verify a spec. The command must not change a `retired` spec or a spec without
its own scenarios.

Outside CI, `zaytra specs check-changes` must fail when a change sets `verified`, `failed` or
`degraded` and the results in the directory given by `--results` do not lead from the previous
status to it. Removing a status and setting `retired` must stay possible, and a moved spec must keep
its status.

In CI, `specs validate` and `specs check-changes` must check structure and implementation changes
without evaluating spec statuses, looking up test reports or requiring verification links. The same
behaviour must be available locally with `--structure-only`. A merge into public `main` that changes
only files under `.github/workflows/` must leave statuses unchanged without requesting test reports.
For other merges a separate workflow must use the last CI and Specs runs for the pull request head
completed before merge. Both tested trees must match the merged tree. Missing or stale reports must
leave statuses unchanged and identify the problem without launching checks again. The workflow must
open or update one pull request naming both runs and close it when no status differs.

#### SC-sx2t — A run changes the statuses

Every scenario of an unmarked spec passes, a scenario of a verified spec fails, and a test of a
third spec is skipped. After `zaytra specs record-results` the first spec is `verified`, the second
is `degraded` and the third has no status. The same results change nothing the second time.

#### SC-sx2u — A developer writes a status by hand

A developer sets `verified` in a spec and commits. The commit-msg hook fails and names the spec and
the status. The developer removes the line and the commit passes. CI accepts changes to any test
status without reading a results directory.

#### SC-sx2v — A run stops before its last test

The CI run of a pull request fails before the last test step. Its failures are recorded, and no spec
becomes `verified` from the tests that passed before the stop.

### BR-sx1f — Verification status is optional and local to a spec

A spec must be valid without `status` or tests. Local validation must accept only `verified`,
`failed`, `degraded` or `retired`. Both `failed` and `degraded` can return to `verified` after a
full passing run. A spec whose requirements no longer apply may be `retired`.

Outside CI, only a `verified` project spec must have a test link for each of its own scenarios. A
link must use the exact unqualified scenario ID in a test title or inline metadata, including
structured `zaytraTest` and `describeSurface` declarations. A comment, a skipped declaration or an
archived test must not satisfy the check. Validation must not require local links for specs in
`specs/system/`. The check must ignore statically skipped tests and their descendants, including
disabled groups, and inspect nested tests in active callbacks. An ID adjacent to a template
interpolation must not count as an exact link. TypeScript assertions and parentheses must preserve
the meaning of literal options, annotations and titles.

#### SC-sx2n — Recording failures keeps the requirements

A project adds a spec without tests or a status. Validation passes. The recorded results give it
`failed` after an initial failure, `verified` after all tests pass, then `degraded` after a
regression. The requirements stay in place and validation leaves each status unchanged.

#### SC-sx2o — A verified scenario lacks a test link

A verified spec has two scenarios. A test names the first, but the second appears only in a comment.
Validation reports the second ID. Once a test names it, validation passes without running the tests.

#### SC-sx2p — Nested tests and literal scenario IDs

A skipped group contains a test with an exact scenario ID. An active test appends a dynamic suffix
directly to that same ID. Validation reports the missing link. An active nested test then names the
exact ID followed by a space and a dynamic description. Validation passes.

#### SC-sx2q — Node.js test context declares a subtest

A test receives a context parameter named `t`. Its callback calls `t.test` with the exact ID of a
verified scenario. Validation finds the link. If the subtest has `{ skip: true } as const`,
validation reports the missing link.

#### SC-sx2r — A Playwright modifier disables the complete group

A Playwright group declares a test before `test.skip(true)` and a nested group after it. Validation
ignores both declarations. An active test in a sibling group still supplies its own link.
