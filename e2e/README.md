# Characterization before service migration

The step 0b suite from `plans/service-migration-define-service.md` captures the observable behaviour
of unmigrated services. The tests use the gateway, HTTP/broker, PostgreSQL and S3; they do not
instantiate internal service classes and do not call scheduler methods directly.

## Running

Node.js 24, Yarn 4.10.3, Docker and Go 1.24.3 (to build MinIO) are required:

```sh
git submodule update --init --recursive
yarn install
yarn zaytra build --no-typecheck --no-prettier --no-eslint
docker compose -p zaytra-migration -f e2e/compose.yml up -d --wait
yarn e2e:migration:s3
```

The last command occupies its own terminal. It builds real MinIO from the pinned commit
`0d7408fc9969caf07de6a8c3a84f9fbb10a6739e` (release `RELEASE.2025-04-22T22-12-26Z`) and starts S3 on
`127.0.0.1:19000`. This is not a mock. `GO_BINARY` lets you specify the path to Go; the sources, the
binary and the data live in the ignored `.zaytra/migration/minio/`. An already built binary is
reused; the first build requires access to GitHub and Go modules. After the tests, stop the process
with Ctrl+C and Docker with `docker compose -p zaytra-migration -f  e2e/compose.yml down`.

Each spec is run **separately**, first in one topology, then in the other:

```sh
yarn e2e:migration monolith migration/http.spec.ts
yarn e2e:migration distributed migration/http.spec.ts
```

Regular files: `http`, `graphql`, `notifications`, `project`, `contracts`, `context`, `delivery`,
`ingress`, `media`, `oauth`, `retry`, `workflows` (suffix `.spec.ts`). The runner does not accept a
directory instead of a file. Playwright uses one worker and zero retries.

Recovery and schedules require the control fixtures to be enabled explicitly:

```sh
E2E_RUNTIME_CONTROL=1 yarn e2e:migration monolith migration/recovery.spec.ts
E2E_SCHEDULE_CLOCK=1 yarn e2e:migration monolith migration/schedules.spec.ts
E2E_SCHEDULE_CLOCK=1 E2E_RETAINED=1 yarn e2e:migration monolith migration/schedules.spec.ts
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
supergraph, starts bootstrap and the gateway, waits for readiness and runs one spec. After the run
it stops its own processes and drops only the databases it created. Existing databases are not
reset. HTTP ports are fixed: runs are sequential, and busy ports are rejected before startup.
Secrets are generated anew. Logs and temporary credentials are stored in
`.zaytra/migration/<topology>/`; they must not be committed. Media deletes the verified S3 object.

Both topologies are derived from `zaytra.e2e.yml` with the same set of services and Apps
(`zaytra-smtp`, `test-twilio`). The monolith combines the API/worker/scheduler roles; the
distributed variant keeps `core-api` and `background`. Background uses the notifications metrics
port `13044`. The fixture substitutes databases, keys, resolver URL, UTC, log level, a drain timeout
of 1 s and a lost-executor detection timeout of 40 s. This is not a run of an unmodified production
config.

## What is captured

The baseline was taken from the PR #16 branch at `d29a63ecc840ebb615dc515b66bf2d789b1ad1a7`, before
the service migration; for final acceptance the branch was synced with `main` at
`9dbf8e72c4f697ef0b9fdc34ef54f0e1741c6843`. The only change to the SDL baseline is the required
`UserUpdateEmailInput.currentPassword`, added in main PR #18. The transport error baseline also
reflects the removal of the diagnostic `serviceName` by gateway masking from the same PR. The other
snapshots did not change. The 0b changes themselves do not touch runtime code or migrations.

| File                                 | Source and normalization                                                                                                                                                                                     |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| `snapshots/declarations.json`        | Bootstrap loader, all eight runtime declarations; Apps are loaded from the platform manifest with a fixed configuration. The built-in test service is excluded. Object keys are sorted, array order is kept. |
| `snapshots/broker.json`              | Real authenticated HTTP manifest; actions, `readOnly`, handler retry metadata and workflow names. Only the runtime name and the derived version hash are removed. The manifest contains no Zod schemas.      |
| `snapshots/admin-schema.graphql`     | `zaytra schema build`, including the shared SDL and the App subgraph. Only the `join__graph` directive URLs are changed so that topologies can be compared; the rest of the AST is kept.                     |
| `snapshots/database-portal.sql`      | `pg_dump --schema-only --no-owner --no-privileges` after migrations and startup; including `iam`, `apps`, `app_zaytra_smtp`, `dbos`, `notifications` and the other schemas.                                  |
| `snapshots/database-zaytra_dbos.sql` | The equivalent dump of the system database: `dbos` and `workflow_control`. PostgreSQL 18 random restrict keys and pg_dump version comments are removed.                                                      |

Snapshots are compared byte for byte. A missing snapshot is an error, not an automatic acceptance.
Updating is done only explicitly, after checking the reason for the contract change:

```sh
E2E_UPDATE_CONTRACTS=1 yarn e2e:migration monolith migration/contracts.spec.ts
yarn e2e:migration distributed migration/contracts.spec.ts
```

`contracts.ts` uses the shared bootstrap loader instead of listing service class paths; after a
service moves to `defineService`, the same check will read the new declaration.

## Scenarios and proof boundaries

| Boundary from §2.4                           | Check                                                                                                                                                                                                                                 |
| -------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| GraphQL queries/mutations/errors             | IAM current/sessions (`SC-bzqg`, `SC-a50t`), project creation and update, `userErrors`, transport error, real JPEG upload (`SC-u4p8`)                                                                                                 |
| Broker results/caller/retry                  | Rejection of a foreign caller (`SC-nd2a`); enqueueing and reading the SMS outbox via an Apps capability; a transient Audit transport failure followed by delivery and a single UPDATE record                                          |
| Workflow idempotency/policy/queues/partition | Repeated project creation (`SC-p7l4`), hidden foreign project (`SC-v5c9`), rejection without a trusted admin context before enqueue, `aggregate_mutations` and partition; notification retry with the same workflowId                 |
| Schedules/retained executor                  | Real Events DLQ and Media GC crons: fixed workflowId, `background_maintenance`, global partition, correct runtime; no runs on the retained executor                                                                                   |
| HTTP IAM                                     | OIDC discovery, PKCE authorization code, hosted consent with CSRF, ID token signature via JWKS, nonce/audience/issuer, userinfo, one-time code; an application token is rejected by the admin resolver                                |
| Admin context                                | Confirmed tenant and cache envelope; rejection for a foreign project and for invalid credentials/payload/token                                                                                                                        |
| Conductor and Apps                           | Health/root/readiness, operator protocol with and without the key; SMTP App subgraph via the gateway, direct ingress and an unknown App, public ingress                                                                               |
| Recovery and effects                         | SIGKILL of the worker between Events → Audit attempts, the same workflow is completed by a new executor without a duplicate record; SMS outbox isolated per project; S3 bytes match the upload, a foreign tenant cannot read the File |
| Static contracts                             | Declarations, broker manifest, supergraph and the schemas of both databases are compared with the immutable baseline                                                                                                                  |

This is a characterization of the categories of the migration contract, not a claim that all draft
scenarios of every service are fulfilled. Existing `SC-*` IDs are given where a test checks the
corresponding scenario; additional protocol checks are named after the observed behaviour, without
invented canonical IDs. Public HTTP routes are disabled for the fixed set of Apps: the ingress and
its rejection are checked, not a non-existent public handler. Retry uses the existing test action
proxy, but the outcome is checked through the gateway and real Events delivery.

Known baseline quirks:

- A corrupted organization ID produces a GraphQL `INTERNAL_SERVER_ERROR` with `data: null`, whereas
  draft `SC-r2d8` requires `userErrors.INVALID_ID`. Fulfilment of `SC-r2d8` is not claimed.
- The project resolver returns `NOT_FOUND` for a foreign tenant before the workflow starts.
- A successful admin-context with project scope returns `cache.complete: false`; such an envelope
  does not allow the gateway to cache the response as fully covered by dependencies.
- Reusing an OAuth code returns HTTP 401 with `invalid_grant`.

GraphQL operations live in `queries/`; documents and types are generated from the supergraph:

```sh
yarn zaytra schema build --config zaytra.e2e.yml
yarn e2e:migration:codegen
yarn tsc -p e2e/tsconfig.json
```

Do not edit `codegen/graphql.ts` by hand. The tests use typed documents.
