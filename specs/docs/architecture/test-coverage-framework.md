---
tags:
  - architecture
  - testing
  - specs
distribution: public
related:
  - specs/canonical/shared/test-coverage-framework
  - specs/docs/architecture/executable-specifications
---

# Test organization and coverage framework

Zaytra tracks traceability across three layers so that public APIs, workflows, schedules, HTTP
endpoints, and executable specifications stay aligned with automated tests:

```text
Surface Manifest (GraphQL / Workflows / Schedules / HTTP / App capabilities)
        ↕  frontmatter `api:`
Canonical Specs (`specs/canonical/`, `BR-*` / `SC-*`)
        ↕  canonical layout + `describeSurface` / `zaytraTest` + runtime reporter
Automated Tests (`e2e/tests/` + unit/integration tests)
```

The same framework runs in the platform monorepo and in customer projects through `zaytra test`.

## Canonical E2E directory layout

Every E2E test file under `e2e/tests/` is organized by owning unit and public surface category:

```text
e2e/
  tests/
    services/
      <service>/
        graphql/
          queries/<operation-kebab>.spec.ts
          mutations/<operation-kebab>.spec.ts
          subscriptions/<operation-kebab>.spec.ts
        ops/
          queries/<operation-kebab>.spec.ts
          mutations/<operation-kebab>.spec.ts
        workflows/<workflow-kebab>.spec.ts
        schedules/<schedule-kebab>.spec.ts
        http/<tag-or-group-kebab>.spec.ts
        browser/<flow-kebab>.spec.ts
    apps/
      <code>/
        lifecycle.spec.ts
        graphql/{queries,mutations,subscriptions}/<operation-kebab>.spec.ts
        workflows/<workflow-kebab>.spec.ts
        capabilities/<capability-kebab>.spec.ts
        http/<tag-or-group-kebab>.spec.ts
        browser/<flow-kebab>.spec.ts
    platform/
      <contract-kebab>.spec.ts
  queries/
    <unit>/<OperationPascal>.gql
```

- Single-operation files (`graphql/*`, `ops/*`, `workflows/*`, `schedules/*`) map 1:1 to a
  discovered operation by kebab-case slug.
- Grouped files (`http/*`, `capabilities/*`) group operations by OpenAPI tag or App capability key.
- Cross-service and platform contracts (`contracts.spec.ts`, `tenant-isolation.spec.ts`,
  `recovery.spec.ts`) live in `e2e/tests/platform/`.
- Legacy files under `e2e/tests/v.1/` are flagged as warnings unless `strictLayout` is enabled or a
  new file is added there in a PR diff (`--base`).

## Structured test metadata

Use `describeSurface` and `zaytraTest` from `e2e/fixtures/testing.ts` (or standard Playwright
`annotation` entries with `zaytra:surface`, `zaytra:workflow`, `zaytra:sc`, and `zaytra:aspect`):

```ts
import { describeSurface, zaytraTest, expect } from "../../../../../fixtures/testing.js";

describeSurface(
  {
    service: "iam",
    surface: "Mutation.projectCreate",
  },
  () => {
    zaytraTest.fixme(
      {
        sc: "SC-p7l4",
        title: "repeated creation returns the same single project",
        aspect: "idempotency",
        tag: ["@stage"],
      },
      async ({ request, endpoints }) => {
        // Call the operation via the GraphQL fixture and assert its observable result.
      },
    );
  },
);
```

Statically skipped tests (`test.skip`, `zaytraTest.skip`, `describeSurface.skip`, `test.fixme`) are
excluded from both spec validation (`zaytra specs validate`) and coverage calculations.

## Evidence and thresholds

The scanner shares TypeScript declaration parsing with `specs validate`. Static links show which
active tests target each scenario and operation. An empty body and a generated `fixme` provide no
coverage. Single-operation files imply one target. HTTP and capability groups require an explicit
target for each test. All supported runners provide scenario evidence. Playwright also records
operation calls and browser interactions.

- `specified` means an active canonical spec references the operation in `api:`.
- `linked` means the scanner identified a nonempty active test.
- `executed` records an observed call, including incidental setup calls and failed attempts.
- `passed` requires a passing test targeting the operation in the linked file and an observed call
  in that test. An expected error response can be a valid negative test.
- `covered` is the evidence used by numeric test thresholds. A passing test that misses a target
  fails alignment. Review the assertions before applying a suggested `verified` status manually.

The PR check compares root SDL fields, HTTP methods and paths, workflow names, schedules and
capability IDs in changed sources against the merge base. It includes local edits and reads Git
objects directly. The CI job checks new operation links and layout without requiring an E2E run. Use
`test check --static` to apply thresholds to links independently of any local report. Runtime
scenario coverage counts each canonical scenario once across passing unit, integration and E2E
tests. A failure overrides a pass. Skips and empty declarations contribute nothing. Percentages use
unrounded counts for gates.

Platform CI checks UI, canonical scenarios, GraphQL and workflows separately at 80% each. The PR
check uses `--static --base <sha>`. The E2E jobs build the platform once and run the suite in six
shards with `yarn e2e:migration:suite monolith --shard=<n>/6 --parallel=2`. Each shard runs two
isolated stands with one Playwright worker each and merges their batch reports. The "Test coverage"
job merges the shard reports with `--merge=<directory>` and downloads the unit and integration
results from the same CI run, including Admin. The report and the threshold check use the same
inputs.

```sh
yarn zaytra test coverage --topology monolith --results .zaytra/spec-results/unit
yarn zaytra test check --topology monolith --results .zaytra/spec-results/unit
```

For a local run, set `ZAYTRA_TEST_RESULTS` to an empty absolute directory before running Jest or
Vitest with the repository reporters. For Node.js, add
`--test-reporter=./scripts/test-results/node.mjs` to `node --test` from the repository root. Pass
that directory to `--results` alongside a current Playwright report. The CLI matches test titles
within the reported file, accepts suite prefixes and rejects an empty directory or a different
reported revision. Without `--results`, the runtime report contains only Playwright.

A failed test and missing coverage are separate results. A shard continues after a failed batch,
reports failures at the end and uploads the logs and Playwright traces of that batch. Optional
skipped tests stay uncovered. Missing results fail the run. Only a complete batch can satisfy
`--require-complete`.

## Runtime Playwright coverage

The reporter records GraphQL calls made with `e2e/fixtures/graphql.ts`. Use `recordHttpExecution`,
`recordWorkflowExecution` or `recordSurfaceExecution` for other observed calls. The JSON includes
HTTP response statuses, GraphQL error codes and user error codes.

Local runs use `.zaytra/test-coverage.json`. The migration runner stores one report per topology in
`.zaytra/test-coverage.<topology>.json`. Inspect each independently with
`yarn zaytra test coverage --topology monolith` or `yarn zaytra test check --topology distributed`.
Use `--report <path>` to read an explicit file or directory of compatible reports.

Each test records its run ID. A single-file rerun replaces that file in the same execution mode and
preserves other evidence only for identical source inputs. A changed revision or project fingerprint
starts fresh evidence. The CLI rejects stale inputs and mixed topologies. Set
`ZAYTRA_COVERAGE_REPORT=<path>` to redirect output or `ZAYTRA_COVERAGE_REPORT=off` to disable
writing. Runs default to partial. Only a runner selecting the complete suite should set
`ZAYTRA_COVERAGE_FULL_RUN=1`. A complete run replaces the previous report. Run spec files
sequentially when sharing an output path.

## Migration checks

- Use `--strict-metadata` to require a known scenario ID (including a local UI ID for browser tests)
  and a supported aspect on active E2E declarations. Operation files need a resolvable target.
  Grouped files need explicit targets. Browser, lifecycle and platform flows may describe a contract
  without a public operation. Unknown explicit operations and aspects fail by default. The diff
  check also enforces required metadata on new files. Legacy files can be migrated incrementally.
- The scanner expands literal `for...of` arrays of primitive values and `Object.entries` over simple
  literal objects. Use direct bindings, template titles and simple conditional literals. Arbitrary
  expressions are never executed. Use explicit declarations for dynamic inputs.
- Set `ZAYTRA_COVERAGE_MODE` to identify a run variant. It defaults to `default`. Set
  `requiredModes` to a mapping from exact project-relative paths to arrays of mode names. Files
  without an entry require the default mode. Use `--require-complete` for a full-run gate. A partial
  batch, a missing active title or a skipped variant fails the gate even when numeric thresholds
  pass. The equivalent configuration keys are `strictMetadata` and `requireComplete`.
- Use `graphqlResponse` for expected GraphQL errors and `opsGraphql` with the owning service origin
  and signed operator context header for `/internal/ops/graphql`. Select one operation by name for
  multiple definitions. The reporter follows fragments, aliases and inclusion directives at the
  root. Use `httpRequest` with a matching OpenAPI template. It leaves redirects and error responses
  available for assertions. Record observed asynchronous outcomes with `recordWorkflowExecution`,
  `recordScheduleExecution` and `recordCapabilityExecution`. An expected absence of work must not be
  reported as a successful invocation.

## CLI commands

| Command                                                                                         | Purpose                                                                                                                     |
| ----------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| `zaytra test inventory [--service <name>] [--kind <kind>] [--json]`                             | List all discovered public operations, workflows, schedules, HTTP routes, App capabilities, and their canonical test paths. |
| `zaytra test coverage [--service <name>] [--report <path>] [--uncovered] [--markdown] [--json]` | Compute static and (when a runtime report exists) dynamic coverage for canonical specs and public operations.               |
| `zaytra test check [--base <ref>] [--strict-layout] [--fail-on-dangling] [--min-scenarios <n>]` | Enforce layout conventions, thresholds, runtime status, and diff-based gates on new operations.                             |
| `zaytra test scaffold <target> [--with-query] [--dry-run] [--force]`                            | Generate a canonical `.spec.ts` file (and optional `.gql` document) for an operation ID, alias, or spec ID.                 |

## Configuration (`zaytra.testing.yml`)

Projects may add an optional `zaytra.testing.yml` at the project root to set coverage thresholds,
layout rules, and documented ignore entries (every ignore entry requires a non-empty `reason`):

```yaml
strictLayout: false
failOnDanglingScenarios: true
requireNewOperations: true
thresholds:
  scenarios: 30
  graphql: 25
  workflows: 20
ignore:
  - target: "e2e/tests/v.1/**"
    reason: "Legacy migration suite being migrated incrementally"
  - target: "workflow:events.dispatchPage"
    reason: "Internal sub-workflow exercised via events.dispatch"
```

## UI E2E coverage

Use a documentation comment at the top of a file, before directives or imports, or on a function,
component, class or method. Each tag occupies one line. An optional scope names the group in that
comment. The CLI scans TypeScript and TSX in `admin/src`, `apps/*/src` and `packages/*/src`,
excluding test files, declarations, dependencies and generated output.

```tsx
/**
 * @e2eScope Invoices
 * @e2e SC-bl2a
 * @e2e UI-f001 — Display the newly created invoice
 */
```

Use an existing active canonical ID for a business requirement. Give each local interaction a unique
ID with four lowercase letters or digits after `UI-`. Local IDs stay out of canonical specification
totals. In a canonical service or App `browser/*.spec.ts` file, link the requirements with literal
metadata. The `ui` field accepts a string or an array. A local UI test can omit `sc`.

```ts
zaytraTest(
  { sc: "SC-bl2a", ui: "UI-f001", title: "create and view an invoice", aspect: "happy-path" },
  async ({ page }) => {
    await createInvoice(page);
    await expect(page.getByRole("heading", { name: "Invoice" })).toBeVisible();
  },
);
```

Run `yarn zaytra test coverage --ui` for source locations and linked tests. Use `--json`,
`--markdown` or `--uncovered` for other views. This inventory is project-wide. Service filters apply
to the existing service reports only.

The project-wide `test check` and focused `test check --ui` use `thresholds.ui` in
`zaytra.testing.yml` (default 100). Override it with `--min-ui <percent>`. The platform sets 80.
With no runtime report, the numerator counts declarations linked to active browser tests. With a
report the passing percentage must also meet the same minimum. Both use all declared UI requirements
as the denominator and compare exact counts before rounding. Invalid tags, duplicate local IDs and
dangling references always fail.

For a declaration to pass, the same browser test must pass with the declared ID in every required
mode. Review assertions to confirm that the browser test exercises the declared behavior. The
focused UI command runs only linked browser files. Its separate partial report cannot satisfy the
full suite check. Select the report explicitly to fail on a missing file.

```sh
yarn e2e:migration:suite monolith --ui
yarn zaytra test check --ui --topology monolith --report .zaytra/test-coverage.ui.monolith.json
```

Set `requireNewUiPages: true` in `zaytra.testing.yml` to require a declaration in new `page.tsx`
files under the scanned roots during `test check --base <ref>`. For a page that needs no browser
scenario, document the reason in a header such as `/** @e2eIgnore Redirect only */`. This exemption
cannot be combined with scenario declarations.
