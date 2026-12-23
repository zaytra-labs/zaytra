---
id: "tc1f"
type: shared
title: Test organization and coverage framework
status: verified
owners:
  - cli
implementation:
  - packages/cli/src/testing/types.ts
  - packages/cli/src/testing/ui.ts
  - tsdoc.json
  - packages/cli/src/testing/layout.ts
  - packages/cli/src/testing/config.ts
  - packages/cli/src/testing/runtime-report.ts
  - packages/cli/src/testing/unit-results.ts
  - packages/cli/src/e2e-conventions.ts
  - scripts/test-results/report.mjs
  - .github/workflows/ci.yml
  - packages/cli/src/testing/surface.ts
  - packages/cli/src/testing/test-scanner.ts
  - packages/cli/src/testing/coverage.ts
  - packages/cli/src/testing/scaffold.ts
  - packages/cli/src/testing/index.ts
  - packages/cli/src/testing/declarations.ts
  - packages/cli/src/testing/diff.ts
  - packages/cli/src/testing/operation-index.ts
  - packages/cli/src/testing/format.ts
  - packages/cli/src/testing/policy.ts
  - packages/cli/src/project-units.ts
  - packages/cli/src/cli.ts
  - e2e/fixtures/admin-shell.mjs
  - e2e/fixtures/stand.ts
  - e2e/fixtures/environment.mjs
  - e2e/fixtures/storage.ts
  - e2e/scripts/minio.mjs
  - e2e/fixtures/graphql.ts
  - e2e/playwright.config.ts
  - e2e/scripts/run.mjs
  - e2e/scripts/suite.ts
  - e2e/scripts/batches.ts
  - .github/workflows/specs.yml
  - e2e/compose.yml
  - zaytra.testing.yml
  - packages/cli/src/commands/test.ts
  - e2e/fixtures/testing.ts
  - e2e/fixtures/coverage-reporter.ts
related:
  - "[[specs/canonical/shared/executable-specifications]]"
  - "[[specs/docs/architecture/test-coverage-framework]]"
  - "[[specs/docs/patterns/e2e-tests]]"
tags:
  - cli
  - testing
  - specs
---

## Requirements

### BR-tc1a — Surface inventory discovers public operations, workflows, schedules, HTTP endpoints, and App capabilities

`zaytra test inventory` must discover every public GraphQL Admin and Ops operation from unit SDL
files, every workflow declared by services and Apps, every scheduled job, every OpenAPI HTTP
endpoint, every App capability operation, and every canonical specification scenario in the project.
Internal GraphQL federation fields such as `_empty`, `_entities`, and `_service` must be excluded,
and each discovered operation must resolve to a deterministic canonical E2E test file path.

#### SC-tc2a — Service operations are discovered with canonical paths

A service declares Admin GraphQL queries and mutations, Ops GraphQL queries, workflows, a `@Cron`
schedule, and an OpenAPI HTTP document. `discoverSurfaceManifest` lists every operation with its
owner unit, surface kind, aliases, and canonical E2E test path while ignoring `_empty`.

#### SC-tc2b — App operations are discovered under the app namespace

An App declares Admin GraphQL operations, lifecycle workflows, and capability operations in
`app.manifest.ts`. `discoverSurfaceManifest` lists each operation under `app:<code>` and maps it to
`e2e/tests/apps/<code>/`.

### BR-tc1b — Canonical E2E test layout mirrors units, surfaces, and operation categories

Canonical E2E test files must be organized under
`e2e/tests/services/<service>/<category>/<slug>.spec.ts`,
`e2e/tests/apps/<code>/<category>/<slug>.spec.ts` (or `lifecycle.spec.ts`), and
`e2e/tests/platform/<slug>.spec.ts`, where `<slug>` is kebab-case. Existing files under
`e2e/tests/v.1/` must be classified as `legacy`, while unknown units, unsupported categories, and
non-kebab filenames must be classified as `invalid`. Under strict layout enforcement, legacy files
must fail validation alongside invalid files.

#### SC-tc2c — Valid canonical paths pass classification

Service mutation files, App lifecycle files, and platform contract files match the canonical layout
rules and report their scope, unit, category, and slug.

#### SC-tc2d — Legacy and invalid paths are classified and enforced under strict mode

A file under `e2e/tests/v.1/` is classified as `legacy`, and files with unknown units or non-kebab
names are classified as `invalid`. With `strictLayout: false` legacy files emit warnings; with
`strictLayout: true` they fail `zaytra test check`.

### BR-tc1c — Static coverage links canonical specs, scenarios, public operations, and test metadata

`zaytra test coverage` must compute static coverage across active (non-retired) canonical scenarios
(`SC-*`) and discovered public operations. An operation must count as specified when a non-retired
spec references its ID or alias in `api:`, and as linked when a nonempty active test in its
single-operation file or explicit metadata identifies it via `describeSurface`, `zaytraTest`, or
Playwright annotations. Statically skipped or disabled tests must not count toward coverage. Unknown
scenario IDs referenced in tests must be reported as dangling links, and ignore entries in
`zaytra.testing.yml` must require a non-empty reason.

#### SC-tc2e — Active metadata links cover operations and scenarios while skipped tests are excluded

A canonical test file uses `describeSurface` and `zaytraTest` for one active scenario and
`zaytraTest.skip` for a second scenario. Both `collectTestLinks` and `analyzeCoverage` record only
the active scenario, mark the declared mutation and workflow as linked, and exclude retired specs
from the active denominator.

#### SC-tc2n — Literal variants retain independent links

A loop over true and false selects a different title and scenario ID per row. A loop over literal
object entries names each service in its test title. The scanner records each declaration with its
own metadata and inherited Playwright annotations without executing the source.

#### SC-tc2o — Metadata checks distinguish operations and platform contracts

An active grouped HTTP test has no scenario, aspect or operation. Strict metadata checks report all
three omissions. A platform contract with a scenario and aspect needs no operation. An unrecognized
operation or aspect fails even when strict metadata checks are disabled.

The platform repository enables strict layout and metadata checks by default. Moving a test back to
the legacy directory or removing the last scenario from an active declaration fails the check even
when the caller provides no comparison branch.

#### SC-tc2f — Dangling scenario IDs and ignore rules are validated

A test references an unknown `SC-zzzz` ID while `zaytra.testing.yml` sets `failOnDanglingScenarios`
and ignores `Query.invoice` with a reason. `analyzeCoverage` excludes `Query.invoice` from the
uncovered count and reports `SC-zzzz`, causing `evaluateCoverageCheck` to fail; an ignore entry
without a reason is rejected when loading the configuration.

### BR-tc1d — Runtime coverage combines test runners and validates alignment

The Playwright coverage reporter must write `.zaytra/test-coverage.json` in a mergeable format where
re-running a single spec file replaces prior entries for that file and execution mode while
preserving results from other files and modes. When supplied to `zaytra test coverage` or
`zaytra test check`, runtime results must detect failed tests and fail the check when a passing test
does not execute its declared or implicit operation. Runtime scenario thresholds must combine
passing Playwright tests with the Jest, Vitest and Node.js results supplied by
`--results <directory>`. The CLI must match a unit or integration test to an active, nonempty
declaration in the reported file, count each scenario once and give a failure precedence over any
pass. A report for a different revision must fail the check. Operation and browser coverage must
still require observed execution through Playwright. The explicit static check must use active test
links and ignore local Playwright reports. Specification-link thresholds must use the static
specification index.

Local reports must flag verified specs with failures and suggest verification when all own scenarios
pass. CI must check specification structure and implementation changes separately from runtime
coverage. It must not validate specification statuses, request evidence for them or suggest status
changes in coverage reports. CI must use the same test results for the coverage report and
the threshold check, including the Billing storage test against an isolated database.

#### SC-tc2g — Sequential single-file runs merge cleanly

Three sequential single-file runs are merged into `.zaytra/test-coverage.json`, where the third run
re-executes the first file after a fix. The merged report keeps both files and reflects the updated
passing status of the re-run file.

#### SC-tc2h — Runtime results surface verification insights and alignment warnings

A passing test calls a different operation or makes no call. The check reports missing evidence and
withholds the verification suggestion. Once all own scenarios pass with their expected operations,
the report suggests `ready-for-verified`. When a `verified` spec has a failing scenario in the
runtime report, `analyzeCoverage` flags `verified-has-failures` and `evaluateCoverageCheck` fails
with `RUNTIME_FAILURE`.

#### SC-tc2w — Multiple runners exercise the same scenario

A Playwright test and a unit test pass for the first scenario. An integration test passes for a
second scenario. Both scenarios count once and the operation count stays unchanged. A skipped test
adds no coverage. If the unit test fails on a later run, only the second scenario counts and the
check reports the failure. Changing the verification status alone leaves the CI result unchanged.

### BR-tc1e — Scaffolding generates canonical E2E specs and GraphQL documents

`zaytra test scaffold <target>` must resolve a target by operation ID, alias, or canonical spec ID
and generate the test file at its canonical path with `describeSurface` metadata and test cases for
every linked canonical scenario. When `--with-query` is passed for a GraphQL operation, it must also
generate a starter `.gql` document in `e2e/queries/<unit>/` with a valid selection for the return
type. Generated cases must remain disabled until implemented. Existing files must not be overwritten
without `--force`.

#### SC-tc2i — Scaffolding generates a canonical spec and GraphQL document

Running `scaffoldSurfaceTest` for `Mutation.invoiceCreate` with `withQuery: true` creates
`e2e/tests/services/billing/graphql/mutations/invoice-create.spec.ts` containing all linked `SC-*`
scenarios and `e2e/queries/billing/InvoiceCreate.gql`, and refuses to overwrite the file without
`force: true`.

### BR-tc1f — Diff-based coverage check gates newly added operations and E2E files

When `--base <ref>` is supplied to `zaytra test check`, newly introduced public operations in
changed source files must be linked to at least one canonical specification and linked to active
tests, and newly added E2E test files must follow the canonical layout. Pre-existing uncovered
operations from `<ref>` must not fail the diff gate.

#### SC-tc2j — Diff gate rejects new unspecified and untested operations and misplaced new E2E files

A commit after `HEAD~1` adds `Mutation.invoiceRefund` without a spec or test and adds a new file
under `e2e/tests/v.1/migration/`. `evaluateCoverageCheck` with `base: "HEAD~1"` reports
`NEW_OPERATION_UNSPECIFIED`, `NEW_OPERATION_UNTESTED`, and `LAYOUT` for the new items while not
failing on pre-existing operations from `HEAD~1`.

### BR-tc1g — Evidence is specific to source, topology and operation

The reporter must attribute calls exactly once to the declaring test file and isolate results by
revision, source fingerprint and topology. Reports must retain the originating run ID and indicate
partial runs. An explicit empty or stale report must fail. A service filter must scope results and
diagnostics while retaining the complete registry for reference validation. Incomplete discovery
must fail. The comparison with a Git base must use operation identities, including the HTTP method,
and preserve identity across file moves.

#### SC-tc2k — CLI and reporter agree on files and service boundaries

Two files execute through Playwright and one is repeated. The selected service has two passing
operations with one call each. Other services are excluded. Results for different topologies stay
separate. Editing the input invalidates the report. An empty report directory is rejected.

#### SC-tc2l — Missing evidence stays visible

An empty test and a grouped test without an operation ID do not establish coverage. An invalid
service declaration fails discovery instead of silently decreasing the operation count.

#### SC-tc2m — Failed and incidental calls

An operation called by a failing test is executed without passing coverage. A successful test covers
its targeted operation while an incidental setup call remains execution evidence only. A mismatched
revision or topology prevents aggregation.

### BR-tc1h — Complete runs and observations

The complete-run check must require a report marked complete and evidence for each active E2E
declaration in each required mode. Skipped and interrupted tests must not satisfy this check. The
platform runner must use one Playwright worker per batch and start each batch on fresh databases. CI
must run up to two batches concurrently per shard. Parallel batches must use separate ports, S3
storage, cache namespaces, logs, traces and report files. The runner must publish a complete report
only after successful execution and a comparison with the expected tests. Files may share a batch
only in the same mode. A file that changes the whole installation must run alone. A run may be split
into shards; only their merged report is compared with the expected tests. A failed batch must keep
its logs and traces without the credentials of its stand. A dry run must validate the configured
execution modes against the selected E2E files before starting any services. Fixtures must preserve
the observed operation, transport status and error codes without recording request bodies. Ops
GraphQL calls must target the owning service at `/internal/ops/graphql`.

#### SC-tc2p — The same file runs in two modes

A schedule file runs normally and in retained mode. A rerun of one mode preserves the other. A
missing mode, a skipped test, a partial report or a duplicate result from another mode cannot
satisfy the complete-run check. If a configured file has been removed, the dry run reports the
missing path and fails.

#### SC-tc2v — Shards of one run

Two stands take batches from one shard. The first free stand takes the next batch. Each stand runs
its files sequentially. A failure preserves the batch's evidence and does not stop the remaining
batches of a coverage run. Together the shards run every file in every required mode exactly once.
The merged report equals the report of a run without shards. If one shard leaves no report, the
merge names its tests as missing and fails.

#### SC-tc2r — Targeted failures and alternative transports

A selected GraphQL mutation uses a fragment, aliased fields and a skipped selection. The report
attributes errors to their response keys. An Ops query sent directly to the service, an HTTP request
with a path parameter, a schedule, a workflow and an App capability each produce their own
observation.

### BR-tc1i — UI requirements need browser evidence

UI coverage must count active, nonempty canonical browser links for static checks and passing
evidence for runtime checks. Both must reach the configured UI percentage, defaulting to 100%.
Invalid declarations and dangling links must fail independently of this threshold. A declaration
references an active canonical scenario or defines a unique local UI ID with a description. A
browser test may use a local ID as its only scenario. Passing coverage requires matching file, title
and scenario evidence for the same test in every configured mode. The UI check must enforce this
when given a runtime report. With the new page policy enabled, a new page in the diff requires a
declaration or an explicit file-level exemption with a reason. A browser run must serve the Admin
and the Ops console on their own origins with separate credentials, so scenarios of both reach their
real sign-in.

#### SC-tc2s — An invoice page requires browser evidence

A page declares a canonical scenario and a local interaction. An API test links the canonical
scenario, but neither UI requirement has a browser link until an active browser test targets it. The
browser test passes in the default mode. Both UI requirements remain unconfirmed until the cache
mode also passes with their IDs. A test of an Ops page signs an operator in on the Ops origin and
confirms its requirements in the same way.

#### SC-tc2t — Invalid UI metadata fails the check

Two declarations reuse a local ID. Another references a retired scenario. The check identifies both
errors and reports a browser test referencing an undeclared UI ID. A new redirect page with a
documented file-level exemption passes the new page policy.

#### SC-tc2u — Static and runtime UI coverage use the same threshold

At a minimum of 80%, four out of five linked UI requirements pass the static check. Four out of five
passing requirements also pass the runtime check. A ratio of 1999 out of 2500 fails either check
even though the displayed percentage rounds to 80%. The focused UI suite writes a separate partial
report. Platform CI enforces 80% for each of UI requirements, canonical scenarios, GraphQL
operations and workflows in both static and monolith runtime checks. Skipped tests give no runtime
credit. The coverage batch continues after failed files and fails at the end if any file failed or
an expected result is absent. A run with skipped tests remains partial.
