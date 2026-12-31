---
tags:
  - pattern
  - testing
  - e2e
  - playwright
related:
  - specs/canonical
  - specs/canonical/shared/test-coverage-framework
  - specs/docs/architecture/multi-tenancy
  - specs/docs/architecture/test-coverage-framework
---

# E2e test requirements

E2e tests confirm Zaytra's observable behavior through the system's public boundaries. They are
executable evidence of the acceptance scenarios from `specs/canonical/`, but they do not replace the
canonical specifications themselves.

## Scope

An e2e test must run a user or cross-service scenario through a supported external interface: the
Admin GraphQL API or the UI. A test may use fixtures to prepare data, provided the action under test
and its result go through the public boundary.

An e2e test should verify the end-to-end contract when the result depends on several components
working together: the gateway, a service, the database, a workflow, a projection, or an external
adapter. Branching inside a single function and implementation details should be verified with
cheaper unit or integration tests.

A test must verify observable behavior, not how it is implemented. Calling private methods, mocking
internal services, and asserting on internal calls do not count as e2e evidence. If the public API
does not expose a required invariant, a controlled storage read may supplement the check of the
public result, but must not replace it or modify data.

## Tracing to the canonical specification

Every e2e test that proves an acceptance scenario must contain the exact stable scenario ID
`SC-<short-id>` in the test name. A business rule ID, a task number, or an arbitrary identifier does
not replace the scenario ID.

```typescript
test("SC-u8c4 creates an invoice from a ready submission", async ({ api }) => {
  // Scenario setup, action, and assertions.
});
```

A single scenario may be confirmed by several tests. Each such test must contain its ID. A test
should have one primary scenario ID so that the cause of a failure and the coverage state stay
unambiguous. With parameterization, the ID must be present in the name of every generated test.

A canonical spec does not contain links to executable tests. A test may reference a stable scenario
ID in its name or metadata. An empty, commented-out, `skip`, or placeholder test is not evidence of
a passing scenario. Review the results before marking a spec `verified`. See `specs/AGENTS.md`.

## Structure and placement

- Canonical spec files are organized by owning unit and surface category under `e2e/tests/`:
  - `e2e/tests/services/<service>/graphql/{queries,mutations,subscriptions}/<operation-kebab>.spec.ts`
  - `e2e/tests/services/<service>/ops/{queries,mutations}/<operation-kebab>.spec.ts`
  - `e2e/tests/services/<service>/workflows/<workflow-kebab>.spec.ts`
  - `e2e/tests/services/<service>/schedules/<schedule-kebab>.spec.ts`
  - `e2e/tests/services/<service>/http/<tag-or-group-kebab>.spec.ts`
  - `e2e/tests/services/<service>/browser/<flow-kebab>.spec.ts`
  - `e2e/tests/apps/<code>/{lifecycle.spec.ts,graphql/...,workflows/...,capabilities/...,http/...,browser/...}`
  - `e2e/tests/platform/<contract-kebab>.spec.ts` for cross-service contracts. Existing files under
    `e2e/tests/v.1/` are treated as legacy and must not receive new tests.
- GraphQL operations should be located in `e2e/queries/<unit>/` in separate `.gql` files.
- Shared setup and actions should be extracted to `e2e/fixtures/`; local details of a single
  scenario should stay next to the test.
- Use `describeSurface` and `zaytraTest` from `e2e/fixtures/testing.ts` (or standard Playwright
  annotations) to bind suites and test cases to public surfaces, workflows, `SC-*` IDs, and test
  aspects (`happy-path`, `auth-unauthenticated`, `auth-forbidden`, `tenant-isolation`, `validation`,
  `idempotency`, `error`, `recovery`).
- Use `zaytra test scaffold <operation-or-spec-id> [--with-query]` to create new canonical spec
  files, `zaytra test inventory` to inspect discovered surfaces, `zaytra test coverage` to inspect
  static and runtime coverage, and `zaytra test check --base <ref>` to enforce layout and coverage
  gates on new operations.
- Regenerate `e2e/codegen/` with `yarn e2e:migration:codegen` after changing query documents.
- `describe` and file names must denote a capability or a public API, and the test name must denote
  the specific behavior and expected result.

A test should follow the Arrange–Act–Assert structure without mandatory comments. Setup creates the
minimal necessary state, the action performs one transition under test, and the assertions confirm
the entire observable result of the scenario.

## Isolation and test data

Every test must be independent of execution order, the number of workers, and the results of other
tests. Do not use state created by another test, fixed globally unique values, or a shared mutable
tenant.

- For Admin API scenarios, use a fresh session from `session(request, endpoints)` or a narrower
  fixture.
- Unique emails, slugs, handles, idempotency keys, and other values with a uniqueness constraint
  must be generated for the specific test.
- A test must create only the data its scenario needs. Large universal seed sets are acceptable only
  for scenarios where the whole set matters.
- Cleanup must be local and own only the resources created by the test. A test must not delete or
  modify unknown processes, tenants, or shared environment data.
- A tenant isolation check must create at least two independent contexts and confirm both the access
  denial and the absence of any change or data leak in the target tenant.

## Running GraphQL operations

Use typed documents from `e2e/codegen/graphql.ts` and the `graphql` fixture for Admin requests. For
Ops, pass the owning service origin and signed operator context header to `opsGraphql`. The fixture
posts to `/internal/ops/graphql`. Use `graphqlResponse` to assert expected GraphQL or transport
errors. Check the HTTP status, stable error code and applicable path or field. Keep the expected
response assertions in the test.

```typescript
zaytraTest(
  {
    sc: "SC-bzqg",
    title: "anonymous query hides the current user",
    aspect: "auth-unauthenticated",
    surface: "Query.currentUser",
  },
  async ({ request, endpoints }) => {
    const data = await graphql(request, endpoints.gateway, CurrentDocument, {});
    expect(data).toEqual({ currentUser: null });
  },
);
```

## Assertion requirements

Assertions must prove all essential results of the scenario and be precise enough that a contract
error does not go unnoticed.

- A successful mutation must verify an empty `userErrors` before checking the payload.
- A negative scenario must verify the specific error code, not just the presence of an error.
- A test must verify the final publicly observable state with a separate query if a single mutation
  response is not enough to prove the result was persisted.
- For a rejected operation, the absence of the forbidden change or side effect must be verified if
  it is part of the scenario.
- Idempotency and concurrency scenarios must verify the number of created results and that
  previously committed state is unchanged, not just that responses are equal.
- List assertions must respect the declared order. If order is not part of the contract, the test
  must compare contents without depending on random order.
- Unconditional snapshot assertions on dynamic responses with IDs, times, or random values are not
  allowed. A snapshot may be used for a stable public contract after dynamic fields are normalized.

## Asynchrony and determinism

Fixed delays such as `waitForTimeout` or `setTimeout` are not allowed as a way to wait for a result.
For workflows, events, and projections, a test must poll the publicly observable state with a
bounded deadline and a clear failure message. The polling interval and deadline must reflect the
system's expected timing rather than hide instability.

A test must control the sources of nondeterminism that affect the contract: time, random values,
locale, and time zone. Exact timestamps should be compared only when precision is part of the
contract; otherwise, an acceptable range or the relative order of events is used.

Retrying a test (`retries`) does not count as fixing flaky behavior. A test that fails depending on
order, worker, environment speed, or random data must be fixed before it is accepted.

## Authorization and security

For a capability with access restrictions, the scenario set should include:

1. a successful action with the required permissions;
2. denial for an unauthenticated caller;
3. denial for an authenticated caller without permission;
4. inability to access a resource of another organization or project;
5. no disclosure of sensitive data in payloads and errors.

Assertions must use public error codes and shape. A test must not pin an internal stack trace or the
full text of an unstable infrastructure message.

## Target environments

A scenario is stored in one place and runs in all compatible environments without duplication.
Separate directories or copies of spec files for stage are not created.

The migration runner provisions a local environment. A remote runner must explicitly select only
scenarios marked `@stage` and supply compatible fixtures. The `@local` tag is not used.

- A tag is set via the `tag` parameter of `test` or `test.describe`. Writing tags into the test name
  is not allowed.
- `@stage` means the scenario is compatible with stage as a whole, including `beforeEach`,
  `beforeAll`, and all fixtures used.
- In files that contain both compatible and incompatible tests, the tag is placed on individual
  `test` calls rather than on a shared `describe`, so that local scenarios do not inherit `@stage`.
- A test with direct access to PostgreSQL, the test action proxy, callback simulators, local mail,
  or process control does not get `@stage`.

The `@prod` tag is not introduced until there is a separate target for production. A production
target requires explicit run confirmation, separate credentials, and a restriction to scenarios that
do not modify data or that guarantee cleanup of created resources; the `@prod` tag will be only one
of the admission conditions.

## Running and verifying changes

Run each file in isolation from the repository root. See `e2e/README.md` for local prerequisites.
The runner creates isolated databases and starts the services for Playwright. Check both topologies.

```bash
yarn e2e:migration monolith e2e/tests/services/iam/graphql/queries/current-user.spec.ts
yarn e2e:migration distributed e2e/tests/services/iam/graphql/queries/current-user.spec.ts
```

For complete evidence, `yarn e2e:migration:suite <topology>` invokes the same runner for batches of
up to six files of one mode. One Playwright worker runs all files in a batch sequentially.
`--parallel=2` lets two stands run separate batches concurrently. Each uses its own ports,
databases, S3 server and report. A test must not depend on the total number of records. A file that
changes the shared admission clock or installation settings belongs in `OWN_STAND` of
`e2e/scripts/batches.ts`. Review the plan with `--dry-run`. Update `requiredModes` when moving
files.

When changing or adding an e2e test, the author must:

1. run the changed spec file;
2. fix the cause of every failure without weakening assertions unless the contract changes;
3. rerun the same spec file until it passes;
4. make sure the diff contains no generated or debug artifacts unrelated to the change.

## Definition of done

An e2e test is ready for review when all of the following conditions are met:

- the test contains a stable scenario ID `SC-...` that exists in a canonical spec;
- public behavior is verified, not the internal implementation;
- setup is minimal, data is unique, and the test is safe to run in parallel;
- the result, errors, and absence of unwanted side effects relevant to the scenario are verified;
- waiting for asynchrony is bounded by a deadline and does not use fixed delays;
- the changed spec file has passed when run on its own;
- the `@stage` tag is assigned only to scenarios fully compatible with stage, and such tests have
  passed with `--target stage`;
- the test has no `only`, unjustified `skip`, debug output, or placeholder assertions.
