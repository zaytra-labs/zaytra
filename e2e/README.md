# Platform end-to-end tests

The suite exercises the platform through the gateway, HTTP, broker, PostgreSQL and S3. It also
covers Admin and Ops browser flows, tenant isolation, billing and workflow recovery.

## Running

Node.js 24, Yarn 4.10.3, Docker and Go 1.24.3 (to build MinIO) are required:

```sh
yarn install --immutable
yarn --cwd admin install --immutable
yarn playwright install chromium
yarn zaytra build --no-typecheck --no-prettier --no-eslint
yarn --cwd admin build:runtime
docker compose -p zaytra-migration -f e2e/compose.yml up -d --wait
yarn e2e:migration:s3
```

CI runs a RustFS server for each stand. For local runs, the last command occupies its own terminal.
It builds real MinIO from the pinned commit `0d7408fc9969caf07de6a8c3a84f9fbb10a6739e` (release
`RELEASE.2025-04-22T22-12-26Z`) and starts S3 on `127.0.0.1:19000`. This is not a mock. `GO_BINARY`
lets you specify the path to Go; the sources, the binary and the data live in the ignored
`.zaytra/migration/minio/`. An already built binary is reused; the first build requires access to
GitHub and Go modules. After the tests, stop the process with Ctrl+C and Docker with
`docker compose -p zaytra-migration -f e2e/compose.yml down`.

Review the batch plan with `--dry-run` first. The suite writes a separate report per topology. Local
runs use one stand by default. To run two batches at once, wait for the first MinIO server to start,
run `E2E_STAND=1 yarn e2e:migration:s3` in another terminal, then use
`yarn e2e:migration:suite monolith --parallel=2`. The second server uses port 29000 and a separate
data directory. Stop both servers after the run.

```sh
yarn e2e:migration:suite monolith --dry-run
yarn e2e:migration:suite monolith
yarn zaytra test check --topology monolith --require-complete
yarn e2e:migration:suite distributed
yarn zaytra test check --topology distributed --require-complete
```

Each stand runs a batch of up to six files sequentially with one Playwright worker and fresh
databases. The first free stand takes the next batch. Browser files, modes and files that change the
whole installation do not mix (`scripts/batches.ts`). The default profile and extra cache, recovery,
schedule and retained variants are defined by `zaytra.testing.yml`. Keep those paths up to date. A
failed batch leaves a partial report, and its logs and Playwright traces stay in
`.zaytra/migration/failures/<batch>/`. CI uses `--shard=<n>/<total> --parallel=2`. Use the same
parallelism for every shard so they agree on the batch assignments. The suite merges batch reports
after all stands finish. The coverage job joins the shard reports with `--merge=<directory>`. The
optional billing browser and load tests require the
[billing overlay](../examples/billing/README.md#test-fixtures). A platform-only run skips them and
cannot satisfy `--require-complete`.

Run `yarn zaytra test check --static` to check links and layout without reading local results. After
a suite run, use `yarn zaytra test coverage --topology monolith` or select `distributed`. To
reproduce the CI scenario calculation, unpack the same revision's `unit-results` artifact into an
empty directory and pass it to both commands.

```sh
yarn zaytra test coverage --topology monolith --results .zaytra/spec-results/unit
yarn zaytra test check --topology monolith --results .zaytra/spec-results/unit
```

[Scenario coverage](../specs/docs/architecture/test-coverage-framework.md) combines Node.js, Jest,
Vitest and Playwright passes. A failure in any runner overrides passes for the same scenario.
Observed operations and UI interactions still come from Playwright.

Run each spec in both topologies. Additional spec paths can share the same run.

```sh
yarn e2e:migration monolith platform/admin-context.spec.ts
yarn e2e:migration distributed platform/admin-context.spec.ts
# The platform mail test uses a loopback SMTP sink on port 15125.
yarn e2e:migration monolith platform/platform-mail.spec.ts
```

Use `E2E_CACHE=1` to enable versioned IAM queries in a per-run namespace. Each authenticated Admin
request still resolves the access token through IAM. The project and context suites exercise name
changes, dependency reporting, grant revocation and tenant closure.

Use the suite dry run to list the canonical paths under `e2e/tests` and their execution modes.
Service tests target individual operations, app tests cover installation and provider capabilities,
and platform tests exercise contracts spanning multiple components. The runner accepts spec files
and uses one Playwright worker with zero retries.

Browser tests cover the Admin and the Ops console. Build the Admin standalone shell to exercise its
real forms and cookie handling. The runner serves two Next.js replicas on ports 13000 and 13001
behind port 18088, alternating authentication requests between them: `http://127.0.0.1:18088` is the
Admin and `http://localhost:18088` is Ops, each with its own client and cookies. The shell receives
only its own configuration and newly generated secrets. Its project root under the run directory
isolates it from the local `.env.admin` file. The browser test starts its own SMTP sink on
port 15125.

```sh
yarn --cwd admin build:runtime
yarn e2e:migration monolith services/iam/browser/admin-auth.spec.ts
E2E_CACHE=1 yarn e2e:migration distributed services/iam/browser/admin-auth.spec.ts
```

`fixtures/admin-browser.ts` holds the shared steps: `openAdmin`, `openWorkspace` and `openOps` sign
a fresh account in, and `withMailbox` receives the mail of the platform. A scenario of a page is
declared in its component with `@e2e` and linked from the test by the same ID.

Billing tests with a real provider need a Stripe sandbox and are skipped in the ordinary suite.
Install the [Stripe CLI](https://docs.stripe.com/stripe-cli) and put `BILLING_API_KEY` and
`BILLING_ACCOUNT` of the sandbox into the shell or `.env`. The key must be a test key. Prepare the
sandbox once in the Stripe Dashboard:

- save a customer portal configuration that lets a customer cancel and change the card;
- set the head office of Stripe Tax to an address in Poland;
- add a domestic tax registration in Poland, and none in another country;
- turn on SEPA Direct Debit in the default payment methods.

The runner reads the settings of tax and SEPA and stops when one is missing. It never changes them.

```sh
yarn --cwd admin build:runtime
yarn e2e:stripe                    # both stands in the monolith
yarn e2e:stripe distributed free   # one stand in the distributed topology
```

The action after an overdue period applies to the whole installation, so there are two stands:
`free` assigns the free profile after a week and `hold` suspends the organization at once. The
runner creates plans for this run and starts `stripe listen`. The signed webhooks pass a relay that
can hold the deliveries of one customer, so a test can lose, repeat or reorder them. Afterwards the
runner archives the plans, and the tests delete their own customers, coupons and test clocks. Other
objects of the sandbox stay as they are.

`fixtures/stripe.ts` holds the steps of an owner and a customer, and `fixtures/stripe-page.ts` the
steps on the pages of Stripe. The product action `test.paidSeats` returns one seat until a test sets
another number. The suite does not cover Paddle. Stripe Tax calculates every checkout. A customer in
Poland pays the tax of 23%, and a customer in Germany pays the bare price.

Recovery and schedules require the control fixtures to be enabled explicitly:

```sh
E2E_RUNTIME_CONTROL=1 yarn e2e:migration monolith platform/recovery.spec.ts
E2E_SCHEDULE_CLOCK=1 yarn e2e:migration monolith platform/schedules.spec.ts
E2E_SCHEDULE_CLOCK=1 E2E_RETAINED=1 yarn e2e:migration monolith platform/schedules.spec.ts
```

The same three commands are run with `distributed`. Recovery forcibly terminates only its own worker
(in the monolith, the shared runtime), starts it again with the same databases and waits for the
unfinished workflow to move to a new executor. Control is available only over loopback with a
one-time credential. Schedules run with the child runtimes' clocks set before
`2030-01-01T03:00:00Z`; timers and the PostgreSQL clock stay real. Real cron callbacks are checked,
not calls to internal methods. In retained mode, the cron boundary and the following discovery
interval are observed with no new jobs. The gateway is not required for these checks and is not
started.

The runner creates two new databases with random names, applies the real migrations, builds the
supergraph, starts bootstrap and the gateway, waits for readiness and runs the selected specs. After
the run it stops its own processes and drops only the databases it created. Existing databases are
not reset. The gateway health port defaults to `14101` (override with `E2E_GATEWAY_HEALTH_PORT`).
Busy ports are rejected before startup. `E2E_STAND=1` to `4` starts another stand next to the
default one. It offsets each listener and S3 port by 10000 per stand and uses its own run directory.
`--parallel=N` reserves consecutive stand IDs starting at `E2E_STAND` (default 0) through at most 4.
Start MinIO once per ID. Stands share PostgreSQL and Redis with separate databases and cache
namespaces. Size PostgreSQL for all pools and set `E2E_POSTGRES_PORT` for a custom server. Secrets
are generated anew. Logs and temporary credentials are stored in `.zaytra/migration/<topology>/`;
they must not be committed. Media deletes the verified S3 object.

Both topologies are derived from `zaytra.e2e.yml` with the same set of services and Apps
(`zaytra-smtp`, `test-twilio`). The monolith combines the API/worker/scheduler roles; the
distributed variant keeps `core-api` and `background`. Background uses the notifications metrics
port `13044`. The fixture substitutes databases, keys, resolver URL, UTC, log level, a drain timeout
of 1 s and a lost-executor detection timeout of 40 s. This is not a run of an unmodified production
config.

## What is captured

The snapshots track the platform contracts. The platform OAuth transition removes the GraphQL login,
credential and session operations from the Admin SDL. Device revocation runs through IAM's account
API. The broker and declaration snapshots exclude the retired session workflow. The business schema
snapshot also captures grant invalidation when a client, resource or consent changes.

| File                                 | Source and normalization                                                                                                                                                                                |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `snapshots/declarations.json`        | The bootstrap loader reads all configured declarations. Apps use the platform manifest with a fixed configuration. The built-in test service is excluded. Object keys are sorted, array order is kept.  |
| `snapshots/broker.json`              | Real authenticated HTTP manifest; actions, `readOnly`, handler retry metadata and workflow names. Only the runtime name and the derived version hash are removed. The manifest contains no Zod schemas. |
| `snapshots/admin-schema.graphql`     | `zaytra schema build`, including the shared SDL and the App subgraph. Only the `join__graph` directive URLs are changed so that topologies can be compared; the rest of the AST is kept.                |
| `snapshots/database-business.sql`    | `pg_dump --schema-only --no-owner --no-privileges` after migrations and startup; including `iam`, `apps`, `app_zaytra_smtp`, `dbos`, `notifications` and the other schemas.                             |
| `snapshots/database-zaytra_dbos.sql` | The equivalent dump of the system database: `dbos`, `workflow_runtime` and `workflow_control`. PostgreSQL 18 random restrict keys and pg_dump version comments are removed.                             |

Snapshots are compared byte for byte. A missing snapshot is an error, not an automatic acceptance.
Updating is done only explicitly, after checking the reason for the contract change:

```sh
E2E_UPDATE_CONTRACTS=1 yarn e2e:migration monolith platform/contracts.spec.ts
yarn e2e:migration distributed platform/contracts.spec.ts
```

`contracts.ts` reads service declarations through the shared bootstrap loader.

## Scenarios and proof boundaries

| Boundary from §2.4                           | Check                                                                                                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GraphQL queries/mutations/errors             | IAM current/sessions (`SC-bzqg`, `SC-a5d1`), project creation, rename and deletion, malformed organization ID (`SC-r2d8`), concurrent first uploads (`SC-u4p8`) and closure                                                           |
| Broker results/caller/retry                  | Rejection of a foreign caller (`SC-nd2a`); enqueueing and reading the SMS outbox via an Apps capability; a transient Audit transport failure followed by delivery and a single UPDATE record                                          |
| Workflow idempotency/policy/queues/partition | Repeated project creation (`SC-p7l4`), hidden foreign project (`SC-v5c9`), rejection without a trusted admin context before enqueue, `aggregate_mutations` and partition; notification retry with the same workflowId                 |
| Schedules/retained executor                  | Real Events DLQ and Media GC crons: fixed workflowId, `background_maintenance`, global partition, correct runtime; no runs on the retained executor                                                                                   |
| HTTP IAM                                     | OIDC discovery, PKCE authorization code, headless registration and scoped session management, ID token signature via JWKS, nonce/audience/issuer, userinfo, one-time code; an application token is rejected by the admin resolver     |
| Admin context                                | Signed project identity, cache dependencies and invalidation on rename or closure, rejection of foreign tenants and invalid credentials                                                                                               |
| Conductor and Apps                           | Health/root/readiness, operator protocol with and without the key; SMTP App subgraph via the gateway, direct ingress and an unknown App, public ingress                                                                               |
| Recovery and effects                         | SIGKILL of the worker between Events → Audit attempts, the same workflow is completed by a new executor without a duplicate record; SMS outbox isolated per project; S3 bytes match the upload, a foreign tenant cannot read the File |
| Static contracts                             | Declarations, broker manifest, supergraph and the schemas of both databases are compared with the immutable baseline                                                                                                                  |

This is a characterization of the categories of the migration contract, not a claim that all draft
scenarios of every service are fulfilled. Existing `SC-*` IDs are given where a test checks the
corresponding scenario; additional protocol checks are named after the observed behaviour, without
invented canonical IDs. Public HTTP routes are disabled for the fixed set of Apps: the ingress and
its rejection are checked, not a non-existent public handler. Retry uses the existing test action
proxy, but the outcome is checked through the gateway and real Events delivery.

The current project and authentication contracts include these responses.

- A malformed organization ID produces `userErrors.INVALID_ID` on `input.organizationId`.
- The project resolver returns `NOT_FOUND` for a foreign tenant before the workflow starts.
- In both cache modes a successful context returns `cache.complete: false`. With `E2E_CACHE=1` the
  envelope also reports the identity, grant and selected tenant dependencies.
- A missing Admin bearer preserves anonymous operations. An invalid bearer returns HTTP 401.
  Unavailable organization and project selections return HTTP 403 after authentication.
- Reusing an OAuth code returns HTTP 400 with `invalid_grant`.

GraphQL operations live in `queries/`; documents and types are generated from the supergraph:

```sh
yarn zaytra schema build --config zaytra.e2e.yml
yarn e2e:migration:codegen
yarn tsc -p e2e/tsconfig.json
```

Do not edit `codegen/graphql.ts` by hand. The tests use typed documents.
