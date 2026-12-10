# Executable specifications

The `specs/` directory holds the normative contracts of products and services. The actual
specifications live only in `specs/canonical/`, shared documentation lives in `specs/docs/`.
Implementation details live in the source code, and the rationale for architecture decisions lives
in `specs/docs/adrs/`.

These rules are the same in every Zaytra project: the framework monorepo and customer projects have
the same `specs/` layout, rules, schema, commands and checks. In a customer project this file,
`specs/docs/AGENTS.md` and `specs/schema/` are written by `zaytra specs sync` and must not be
edited. How the framework works is explained in `architecture/executable-specifications.md` of the
platform documentation: `specs/docs/` in the monorepo, `specs/system/docs/` in a customer project.
This file is delivered unchanged, so it links only to paths that exist in both.

## Layers

- `specs/canonical/` and `specs/docs/` hold the specs and documentation of this project: the
  platform in the monorepo, the product in a customer project.
- `specs/system/` holds the specs and public documentation of the platform the project builds on,
  written by `zaytra specs sync` from the installed `zaytra` package. It is read-only and empty in
  the monorepo, which builds on nothing.
- Spec, business rule and scenario IDs are unique within a layer.
- A reference to a spec of this project is unqualified. A reference to a spec in `specs/system/` is
  qualified with `zaytra:` (see "Composition").
- References go only from a project to the platform. Composition only adds requirements: a spec
  cannot change, override or relax a platform requirement. A stricter rule is a requirement of the
  spec itself.
- Before writing a spec, read the specs and documentation relevant to the task in both
  `specs/canonical/` and `specs/system/`, and rely on platform behaviour through `includes`,
  `depends_on` and `related` instead of restating it.

## Language

- All normative text, headings, requirement titles, scenarios and explanations in canonical specs
  are written in English. Cyrillic and other non-English text are not allowed and fail validation.
- Shared documentation in `specs/docs/` follows `specs/docs/AGENTS.md` and is written in English
  too.
- Stable machine identifiers of specifications such as `h4w9`, business rules such as `BR-z6p3` and
  scenarios such as `SC-u8c4`, `type` and `status` values, frontmatter keys, paths, API names and
  error codes are kept as they are.
- Normative requirements use lowercase "must" and "must not". Uppercase RFC 2119 keywords (`MUST`,
  `SHALL`, `SHOULD`, `MAY`) are not used.
- The OpenSpec machine heading `Requirements` is always kept as is.
- Acceptance scenarios are described as plain English prose. Gherkin steps `GIVEN`, `WHEN`, `THEN`,
  `AND` and `BUT` are not allowed.

## Required structure

- Each specification is a Markdown file with YAML frontmatter.
- Service specifications are stored only in `specs/canonical/services/<service>/`.
- The composition specification of a service is stored in
  `specs/canonical/services/<service>/index.md`; features and contracts owned by the service are
  separate files in the same folder.
- Flat service files directly in `specs/canonical/services/` are not allowed.
- Each specification has a stable `id` that is unique within its layer.
- Relations use the typed fields `parent`, `depends_on`, `related` and `related_adrs`.
- Each normative business rule has a stable ID in the format `BR-<short-id>`, unique within its
  layer.
- Each acceptance scenario has a stable ID in the format `SC-<short-id>`, unique within its layer.
- Each accepted business rule is linked to at least one acceptance scenario.
- Renaming or moving a file must not change its ID.
- After the frontmatter, a canonical specification contains only the `## Requirements` section with
  normative requirements and nested scenarios.
- A separate Markdown title heading is not allowed: the specification title is stored only in the
  `title` frontmatter field.
- Explanatory sections and free text outside the requirement structure are not allowed between the
  frontmatter and `## Requirements`, after the last scenario, or between requirements.
- Sections such as `Purpose`, `Specification status`, `Responsibility`, `Features`, `Participants`,
  `Preconditions`, `Invariants`, `Error contract`, summary, rationale and implementation notes are
  not allowed in canonical specs. Such information is expressed as normative requirements and
  scenarios or moved to `specs/docs/`.
- A composition specification without its own requirements contains only frontmatter; included
  requirements are listed through `includes` in the frontmatter.
- Canonical specifications keep requirements in the `## Requirements` section.
- A requirement heading looks like `### BR-z6p3 — Title`.
- A scenario is nested in its requirement and has the heading `#### SC-u8c4 — Title`.
- A scenario body consists of one or more paragraphs that describe the initial situation, the action
  and the observable result in plain language.
- Free text outside the requirement structure is not allowed after a scenario description.

## Composition

A canonical specification can include other canonical specifications through frontmatter:

```yaml
includes:
  - spec: u5k2
    ref: "[[specs/canonical/shared/durable-mutation]]"
```

- `spec` is the stable identifier for tooling. A spec in `specs/system/` is referenced with the
  `zaytra:` prefix, and its `ref` resolves inside `specs/system/`:

```yaml
includes:
  - spec: zaytra:u5k2
    ref: "[[specs/system/canonical/shared/durable-mutation]]"
```

- `ref` is an Obsidian graph link that must resolve to the same spec ID.
- Includes are recursive and can point to shared specs, libraries, features, contracts or services.
- Composition only adds requirements. A consumer cannot override an imported requirement.
- Repeated includes are deduplicated by layer and by stable specification and requirement IDs.
- Cycles and conflicting requirement or scenario IDs are validation errors.
- The `shared` type contains reusable normative requirements.
- The `library` type groups several specifications and may have no requirements of its own.

The `zaytra specs compose <spec-id>` command produces a flat effective view. Requirements from
`specs/system/` appear in it as `zaytra:BR-<short-id>` and are marked read-only.

## Content boundaries

- Describe observable behaviour, inputs, outputs, invariants, authorization, tenant isolation,
  errors, idempotency, concurrency and transaction boundaries when they apply.
- Do not copy implementation details into specifications.
- Do not use specifications as implementation plans, a changelog or a task tracker.
- For architectural rationale, link to an ADR instead of duplicating its text.
- Phrase normative requirements with "must" and "must not".

## Workflow and checks

- Before planning or changing behaviour, find the specs that cover it and read their effective view
  with `zaytra specs compose <spec-id>`, including the platform requirements it pulls in.
- A change in observable behaviour updates the spec in the same change. New behaviour gets a
  business rule and at least one scenario; removed behaviour removes the requirement, and a spec
  with no normative requirements left gets the status `retired`. IDs are never reused.
- A new service or App gets its composition spec in `specs/canonical/services/<name>/index.md` or
  `specs/canonical/apps/<code>/index.md` in the same change.
- Keep `implementation` accurate: list the source files that realise the spec, and update the list
  when files move.
- After any change, run `zaytra specs validate` and `zaytra specs check-changes --staged` (through
  `yarn zaytra` in the monorepo, `npx zaytra` or the package manager of a customer project) and fix
  every error before finishing the task. `check-changes` fails when a file listed in the
  `implementation` of a spec changed without that spec. Use `--allow-unchanged` only when the change
  does not alter observable behaviour, and say so in the pull request, which then needs the
  `no-spec-change` label.
- The pre-commit hook in `.githooks/pre-commit` runs both checks, and CI runs them on every pull
  request with the base branch as `--base` (through `zaytra validate` in a customer project). Do not
  skip the hook with `--no-verify`.
- In a customer project, run `zaytra specs sync` after installing another `zaytra` version and
  commit the rules and schema it writes; `zaytra specs validate` fails while the managed files or
  `specs/system/` differ from it. Installing dependencies writes only `specs/system/`.

## Lifecycle

Only the following canonical specification statuses are allowed:

- `draft`: under discussion and not yet normative;
- `accepted`: accepted and mandatory;
- `retired`: no longer normative.

Do not write `implemented` or `verified` by hand. Scenario verification runs separately from
canonical specs and does not change their content.

Canonical specs do not contain links to tests. Tests may reference stable scenario IDs in their
names or metadata on their own.
