---
tags: [observability, dbos, collectors]
---

# DBOS and dependencies

Stage 3 is attached in bootstrap when `observability.enabled: true` and
`observability.metrics.enabled: true`. Without metrics, no readers, collectors, or their timers are
created. Application workflows, repositories, and their transactions do not change. Application
PostgreSQL pools, queries, and transactions are not observed by this layer, and no DB metrics are
exported.

## Workflows and steps

`WorkflowModuleConfig.extensions` receives one observer. Workflow names/service are taken from the
command declarations. When an instance is registered, `WorkflowRegistry` publishes an immutable step
catalog built from the existing decorator metadata, including inherited methods and static aliases.
Unknown workflow/step names are normalized to `unknown`; the execution ID is not exported.

`workflow_started_total`, `workflow_completed_total`, `workflow_duration_seconds`, and
`workflow_active` describe an **attempt to execute the body** of a workflow, including compensation.
Re-execution after recovery creates a new attempt. A successful return from the body does not
confirm that DBOS wrote the terminal status and is not a durable business result. There is no
separate counter of terminal outcomes: there is no reliable public hook for committing the terminal
state at this boundary.

`workflow_step_attempts_total` and `workflow_step_duration_seconds` count only the `attempt` phase
of regular and transactional steps. Each retry attempt is counted separately. The `durable` phase,
including `committed` and `replayed`, does not duplicate attempts. A replay that does not invoke the
callback does not create a new step series. A successful transactional callback body does not yet
guarantee a commit: a subsequent serialization retry can produce another attempt. Direct
`DBOS.runStep` calls outside the shared executor (in particular, regular compensation) have no
separate step metrics; they are included in the workflow duration.

## Queues and replicas

One collector per process reads only `${schema}.workflow_status`: `status = 'ENQUEUED'`, queues from
the static `WorkflowModuleConfig.queues`. The snapshot includes all application names and execution
versions in this system DB. Grouping is by queue, without tenant, IDs, or workflow payload.

Depth is the number of ENQUEUED rows, excluding PENDING, DELAYED, and terminal rows. It is the
backlog awaiting dispatch, including paused/concurrency-limited queues. Age is the age since the
`created_at` of the oldest ENQUEUED record at snapshot time. It is not the time since the last
enqueue/retry and not a forecast of worker availability. An empty queue after a successful read
yields depth/age 0. Before the first successful read, queue series are absent; a zero collector
timestamp means no data. On error the previous snapshot is kept.

Several replicas of the same system DB publish the same global queue snapshot: **they must not be
summed**. An external consumer picks a fresh replica or uses the max among fresh snapshots, taking
their time skew into account. Different system DBs are distinguished by external target labels. The
application exposition has no target labels.

## Collectors and lifecycle

`observability.collectors` sets `interval_ms` (15000 by default), `timeout_ms` (5000), and
`concurrency` (1, allowed 1–8). The timeout is less than the interval. The interval is chosen to be
no less than the external scrape interval; the application does not receive the external collector's
schedule automatically.

SQL readers use separate read-only pools with `max: 1`, a connect timeout, a server-side
`statement_timeout`, and query cancellation via the public `cancel()`. The DBOS reader uses at most
one additional SQL connection per process and does not occupy the application pool. A shared budget
limits concurrently running collects.

The first refresh starts in the background and does not delay bootstrap/readiness. Subsequent
attempts happen no more often than the interval. A scrape reads only local gauges without running
SQL. An external DB failure does not change the application result. An error/timeout increments
collector errors with `refresh_failed`/`timeout`; the last success timestamp stays unchanged. Age
also remains a snapshot value: staleness must be checked by the timestamp, and an unchanged age must
not be considered fresh.

After a timeout, a late result is not published. A non-cancellable source holds its concurrency slot
and its active flag until it actually completes: background queries do not accumulate. A cancellable
source takes part in subsequent refreshes after recovery. The budget wait queue is limited to 32
collectors; waiting is cancellable too. Stop cancels the current work and the timer without
incrementing errors. Bootstrap releases subscriptions, collectors, and separate pools before
disposing the registry. Repeated stop/dispose is safe.

## Dependencies

`providerFactory.operations` explicitly lists the client interface. With metrics opt-in, bootstrap
attaches `configureProviderObservers`, and the factory creates a separate facade that delegates
calls to the original object. It preserves the receiver, results, and exceptions; methods of the
original client are not replaced, and internal calls are not counted twice. The contract is intended
for async interfaces made of the listed methods, with no public fields and no `instanceof`
requirements.

Duration covers the full Apps port call and result validation; it is not a separate HTTP round trip
to the provider. A failure has outcome `error`, a return has `success`, even if an application-level
rejection is returned. Remote provider names, URLs, credentials, and error messages are not part of
labels. Broker metrics describe a different boundary and are kept. MinIO, Redis, and other clients
without an attached public hook are not covered by this stage.

## Series budget and tests

All formulas are upper bounds; series are created on observation. For H buckets a histogram creates
H+3 series (+Inf, sum, count).

- Workflows: for W declared workflows plus unknown — 2 start/active counters and 2 outcomes × (1
  completion counter + 17 histogram series) per workflow.
- Steps: for each workflow, K registered steps plus unknown — K × 2 outcomes × (1 counter + 17
  histogram series).
- Queues: 2 × Q gauges, where Q is the number of queues declared by the process.
- Dependencies: 23 operations × 2 outcomes × (1 counter + 16 histogram series); the bounded unknown
  fallback adds at most one operation per port.
- Collectors: 1 last-success gauge and up to 2 error counters (2 codes per collector).

`packages/observability/test/stage3.test.ts` checks retries/replay, bounded labels, facades,
observer errors, queue snapshots, timeout/stale/recovery, and the absence of collect on scrape. The
fixtures run without PostgreSQL, a DBOS server, or a monitoring stack. The installed DBOS schema/API
is checked against the SDK sources; real SQL integration/load tests are not run in these fixtures.
