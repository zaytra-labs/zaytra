---
tags:
  - architecture
  - specs
distribution: public
related:
  - specs/AGENTS.md
  - specs/index
---

# How executable specifications work

Executable specifications are the normative contract of a Zaytra product: what the system must do,
written so that people, coding agents and tooling read the same thing. This document explains the
model, the files, the commands and the workflow. The exact rules are in `specs/AGENTS.md`; this
document does not repeat them all.

## What a spec is and is not

A spec describes observable behaviour: inputs, outputs, business rules, invariants, authorization,
tenant isolation, errors, idempotency and transaction boundaries. It does not describe how the code
is written, it is not a plan, a changelog or a task tracker, and it does not explain why a decision
was made.

| Question                          | Where the answer lives |
| --------------------------------- | ---------------------- |
| What must the system do?          | `specs/canonical/`     |
| How is the system built and why?  | `specs/docs/`          |
| Why was this decision made?       | `specs/docs/adrs/`     |
| How exactly is it implemented?    | the source code        |
| Does the code do what it must do? | tests                  |

## The model

```text
service spec
  └─ feature / contract / shared / library spec
       └─ business rule      BR-<short-id>
            └─ scenario      SC-<short-id>
                 └─ test that mentions SC-<short-id>
```

- A **spec** is one Markdown file with YAML frontmatter and a single `## Requirements` section. Its
  `id` is a stable four-character identifier; the file can be renamed or moved without changing it.
- A **business rule** is a requirement heading `### BR-q4d8 — Title` followed by normative text with
  "must" and "must not".
- A **scenario** is a heading `#### SC-m7h2 — Title` nested in its rule, followed by plain prose:
  the initial situation, the action and the observable result. Every rule has at least one scenario.
- A **test** links itself to a scenario by mentioning its ID in its name or metadata. The spec never
  links to tests.

A shortened example from IAM:

```markdown
---
id: "ycgv"
type: feature
title: "`projectUpdate` workflow"
service: iam
parent: "[[specs/canonical/services/iam/index]]"
includes:
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
---

## Requirements

### BR-q4d8 — Changing the profile is allowed only within the scope of an accessible project

`projectUpdate` must require the `write` permission on the `project.profile` resource ...

#### SC-m7h2 — No permission for the project profile

A member without the `write` permission calls `projectUpdate`. The call fails with an access error,
and nothing is stored or published.
```

## Spec types

| Type       | Purpose                                                                        |
| ---------- | ------------------------------------------------------------------------------ |
| `service`  | composition root of one service, `specs/canonical/services/<service>/index.md` |
| `feature`  | one capability of a service: a workflow, a query, a mutation                   |
| `contract` | a data or API contract owned by a service                                      |
| `shared`   | reusable requirements that many specs include, such as tenant isolation        |
| `library`  | a group of specs included together; may have no requirements of its own        |
| `rule`     | a standalone business rule                                                     |
| `index`    | a navigation page                                                              |

Frontmatter fields are defined in `specs/schema/spec.schema.json`. Relations use `parent`,
`depends_on`, `related` and `related_adrs`; `api` and `implementation` point to the API names and
source files that realise the spec.

## Composition

A spec does not copy requirements from another spec, it includes it:

```yaml
includes:
  - spec: u5k2
    ref: "[[specs/canonical/shared/durable-mutation]]"
```

Includes are recursive. The **effective view** of a spec is its own requirements plus every
requirement it includes, deduplicated by ID. Composition only adds requirements: an including spec
cannot change, override or relax an included one. Cycles and conflicting IDs are errors.

`zaytra specs compose <spec-id>` prints the effective view with the source of each requirement. This
is what a person or an agent reads before working on a feature: the full list of rules it must
satisfy, including the shared ones.

## Lifecycle

The requirements of a new spec apply immediately. Omit `status`: `zaytra specs record-results` sets
it from the JSON reports of a test run. It is optional and local to the spec's own scenarios.

| Status     | Meaning                                                         |
| ---------- | --------------------------------------------------------------- |
| `verified` | Tests passed for every own scenario.                            |
| `failed`   | A test failed before the spec was ever verified. Keep the spec. |
| `degraded` | A previously verified spec now has a failing scenario.          |
| `retired`  | The requirements no longer apply.                               |

For example, a billing spec starts without a status. Its first failing run warrants `failed`. After
all scenarios pass, it becomes `verified`. A later failure changes that to `degraded`. A full
passing run returns it to `verified`. Skipped tests or missing coverage alone establish neither
success nor failure. Remove an outdated result when changing requirements.

Local hooks require matching reports for a new test result. The author may remove a status or set
`retired`. In CI, `specs validate --structure-only` and `specs check-changes --structure-only` check
the structure and changes without reading results, checking statuses or requiring verification
links. The CLI also selects this mode with `CI=true`. Coverage comes from executed tests.

Merges that change only `.github/workflows/` skip `Spec statuses` because the pull request may have
no test reports. For other merges to public `main`, it reads the last CI and Specs runs for the
merged pull request head. It compares tested and merged Git trees, so a squash merge can reuse
results even when commit IDs differ. Missing, expired or mismatched reports stop the update. It
opens or updates one pull request and closes it when there are no status changes.

The CI job combines Node.js, Jest, Vitest and Playwright reports. The Specs job also records the
coverage framework tests. Both workflows upload their own `spec-results-<attempt>` artifact on pull
requests targeting main. The reader accepts full test names with a suite prefix or individual
titles.

Only local validation of `verified` requires a test link per own scenario. Put an exact ID in a
`test` or `it` title or inline metadata. For Playwright use `e2e/**/*.spec.ts`. See
`specs/AGENTS.md` for the other supported paths. Validation checks references without running tests
or changing status. Each included spec retains its own status. A composition without its own
scenarios needs no status.

## Validation

`zaytra specs validate` checks the whole `specs/` tree and fails on the first error:

- frontmatter: required fields, the ID format, locally an allowed status if present;
- structure: only `## Requirements`, rule and scenario headings and IDs, at least one scenario per
  rule, no Gherkin steps, no uppercase RFC 2119 keywords;
- uniqueness of spec, rule and scenario IDs;
- wiki links resolve, and every `includes` entry points to the spec with that ID;
- composition: no cycles, no conflicting requirements;
- local verification checks a test link for each own scenario of a `verified` spec;
- the language rule;
- every `implementation` path exists, and every service and App has a composition spec;
- in a customer project, the rules, the schema and `specs/system/` equal the installed `zaytra`; in
  the monorepo they are the source, so there is nothing to compare.

`zaytra specs check-changes --base <ref>` checks a change against its base: a change to a file
listed in the `implementation` of a spec must change that spec too, or its commit must record why
the spec stays as it is:

```text
Rename the internal helpers of the sign-in form

Spec-Unchanged: ea71 - only private names changed
```

The reason lives in the history next to the change that it explains, so it cannot become outdated
and nothing has to be cleaned up. It covers its commit and the earlier commits of the branch: the
next change to the same file needs its own reason or a changed spec. The check cannot tell whether a
reason is true; review and the tests linked to the scenarios do that.

The pre-commit hook validates the specs, the commit-msg hook checks the change with its message, and
CI runs both on every pull request (through `zaytra validate` in a customer project), so a change
that skips the specs does not pass.

## One framework for the monorepo and customer projects

A customer project works with specs exactly as the framework monorepo does. Both have the same
`specs/` layout, the same rules, schema and validator, the same `zaytra specs` commands and the same
CI check:

```
specs/
  AGENTS.md          # the rules
  schema/            # the frontmatter schema
  index.md           # the start page of the project specs
  canonical/         # the specs of this project
  docs/              # the documentation of this project, with docs/AGENTS.md
  system/            # the platform specs the project builds on, read-only
```

The difference is only in the data:

- the monorepo specifies the Zaytra platform and builds on nothing, so `specs/system/` is empty, and
  `specs/AGENTS.md`, `specs/docs/AGENTS.md` and `specs/schema/` are their source;
- a customer project specifies its product and builds on the platform, so `zaytra specs sync` writes
  the platform specs and public documentation into `specs/system/` and the rules and schema of the
  installed `zaytra` into the same paths as in the monorepo. `zaytra create` and `zaytra upgrade`
  run it.

The specs of a project and the platform specs differ in the level of abstraction, not in the rules.
Platform specs describe platform services, shared contracts and extension points. Product specs
describe the services, features, Apps and contracts of the product and rely on platform behaviour
through `includes` and `depends_on` instead of restating it, for example a customer service includes
the platform tenant isolation contract:

```yaml
includes:
  - spec: zaytra:t9b6
    ref: "[[specs/system/canonical/shared/tenant-isolation]]"
```

- IDs are unique within a layer, so a new platform release cannot collide with a customer ID.
- References to the own specs are unqualified, references to `specs/system/` use `zaytra:`.
- References go only from a project to the platform, and the platform specs are read-only: a project
  cannot change, override or relax a platform requirement.
- In the effective view, platform requirements appear as `zaytra:BR-<short-id>`.

`zaytra specs sync` rewrites the wiki links of the delivered platform specs and documents from
`specs/canonical/` and `specs/docs/` to `specs/system/canonical/` and `specs/system/docs/`, so they
resolve inside the system layer. An unqualified `spec` inside `specs/system/` refers to the platform
layer itself.

## Workflow

For a person or a coding agent changing behaviour:

1. Find the specs that cover the change and read their effective view with
   `zaytra specs compose <spec-id>`.
2. Update the spec in the same change as the code. New behaviour gets a business rule and at least
   one scenario; removed behaviour removes the requirement. IDs are never reused.
3. When adding tests, link their scenario IDs. Do not write a test result into `status`.
4. Run `zaytra specs validate` and `zaytra specs check-changes --staged` and fix every error. If the
   observable behaviour is the same, record the reason in a `Spec-Unchanged` line of the commit.

Coding agents learn this from the rules they read first: the root `AGENTS.md` of every project links
`specs/AGENTS.md` and `specs/docs/AGENTS.md`, and `CLAUDE.md` imports `AGENTS.md` for agents that do
not read it. In the monorepo these files are written by hand, in a customer project `zaytra create`
writes them, and the rules files are the same. The instructions say what to do; the hook and CI
reject a change that did not do it.

## Browsing

Open the repository root as an Obsidian vault to browse specs, ADRs and backlinks as one graph. The
start page is `specs/index.md`.
