# DBOS load on PostgreSQL: code analysis

Date: September 17, 2026. Scope: the current checkout, local and Helm configurations,
`@zaytra/workflow-runtime`, Workflow Control, and the installed DBOS SDK 4.27.6.

This is a static audit, not a measurement of a running database. No connections to PostgreSQL, load
runs, tests, builds, or service launches were performed. QPS, CPU, IOPS, WAL, and latency values
were not measured. The numeric examples below are computed models with explicitly stated conditions.
Conclusions about internal SDK behavior were checked against the installed `node_modules`; they
should be reconciled with the actual deployment artifact.

## Main conclusion

The source code had several sources of load that grew faster than the useful number of business
commands: repeated full-history scans by Workflow Control, rewriting of unchanged observations, and
auditing of the full responses of these scans. These areas were eliminated before increasing pools
and the number of workers.

| Priority | Source                                             | Status                      | What increases the load                                                     |
| -------- | -------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------- |
| High     | Full history scan via OFFSET                       | Removed                     | Size of the accumulated history, even without new commands                  |
| High     | Row-by-row observation rewrites and response audit | Removed                     | Each page read and each repeated scan                                       |
| High     | Incomplete retention lifecycle                     | Fixed for the system DB     | Accumulation of workflows, their projections, and transactional checkpoints |
| Medium   | Pools without a confirmed overall budget           | Requires measurement        | Number of runtime replicas and actually used connections                    |
| Medium   | Queues without an overall limit                    | Next system-level work item | Number of runtime replicas and active partitions                            |
| Medium   | Workflow Control transport polling                 | Fixed                       | Number of concurrently pending responses and their latency                  |
| Local    | `log_statement=all`                                | Remove before measuring     | Every SQL query, including polling                                          |

Priority indicates the order of investigation and improvement, not a proven cause of the current
slowdown.

## Where exactly the load arises

`workflows.dbos_database_url` directs DBOS system state and the `workflow_control` schema to
`zaytra_dbos`. The transactional datasource works with the business database; the
`dbos.transaction_completion` table is committed there together with domain changes. Therefore not
every DBOS checkpoint is written to the system database.

In the local compose, both databases are in the same PostgreSQL: separation by database name does
not separate CPU, disk, WAL, and the connection limit. In deployment, the DBOS URL is set
separately; the physical placement cannot be determined from the repository alone.

Sources: [configuration](../../../zaytra.yml),
[database initialization](../../../infra/postgres/init.sql),
[datasource](../../../packages/service-runtime/src/database/DatabaseModule.ts).

## 1. Workflow Control constantly scans the whole history via OFFSET — fixed

At the time of the original review, the observer read pages of 100 workflows up to a recorded
`scan_end_at`, accumulating `scan_offset`. A full page schedules the next run about a second later;
the end of a scan resets the offset and schedules the next scan in 30 seconds. Separately, up to 100
stale active IDs and up to 100 explicitly requested IDs are re-read. One control-plane process runs
one observer tick no more than once per second, serving one application per tick.

This is not "the whole history every 30 seconds": with a large history, one long scan runs
continuously, followed by a pause. For 1 million records, about 10,000 pages and at least roughly
2.8 hours are required with one application and an ideal pace of 1 page/s. Other applications and
SQL latency lengthen the cycle.

The SDK builds `ORDER BY created_at ... LIMIT ... OFFSET ...`. The total number of skipped positions
over a full scan of N rows with pages of B is approximately N²/(2B). For N=1 million and B=100, this
is about 5 billion positions. This is an estimate of offset pagination work, not the number of
physical disk reads: the specific plan and cache can change the cost substantially.

Fix: the observer and projection were removed. Each administrative list reads `workflow_status`
directly from the system database with a tenant filter, `totalCount`, and keyset pagination by the
selected field and `workflow_uuid`. The detail view and parent/fork links are also read point-wise
from DBOS, so a change to an old workflow is visible immediately after commit and requires no
refresh.

Source:
[direct DBOS read](../../../services/workflow-control/src/repositories/WorkflowRunRepository.ts).

## 2. Observation itself generates writes and WAL — fixed

At the time of the original review, `observeMany` called `observe` sequentially for each row. For a
fresh observation, the application row is locked, the existing state is SELECTed, and an INSERT ON
CONFLICT UPDATE with RETURNING is executed. The stale check rejects an older observation time or an
older sourceUpdatedAt, but does not skip an unchanged state with a new observedAt.

Therefore a page of 100 rows produces on the order of 300 SQL commands inside a shared transaction,
plus lease and transaction management. These are not 100 separate COMMITs: nested calls reuse the
transaction. The application row stays locked while the page is processed. Even completed workflows
get new row versions; the active refresh index does not eliminate these writes.

In addition, `router.read` went through the shared audit: the full `list_workflows` response was
stored in `request_audit.response`. Thus the metadata of a historical page was saved again on every
scan, in addition to the current projection. Audit is kept for 30 days. At a hypothetical sustained
rate of 1 read/s, this is 86,400 audit rows per day and 2.592 million over 30 days. Observer
responses exclude workflow input/output but contain the other returned fields.

Fix: the observer, `workflow_run`, scan/refresh state, and the related audit were removed. Reading
`workflow_status` creates no copy of rows and generates no Workflow Control WAL. Automatic control
reads store only the type, request ID, error, and item count in the audit; user control responses
continue to be stored in full.

Sources:
[direct read](../../../services/workflow-control/src/repositories/WorkflowRunRepository.ts),
[read route](../../../services/workflow-control/src/control/commandRouter.ts),
[audit and cleanup](../../../services/workflow-control/src/repositories/ControlRepository.ts).

## 3. DBOS history cleanup

The former automatic policy deleted a batch only from `workflow_status` by creation age. The payload
tables and `transaction_completion` lacked the required cascade and would have been left as orphans.
Until the period expired, completed history was kept in full; the SUCCESS status itself did not mean
immediate deletion. These two mechanisms must not be conflated when estimating database size.

The automation was replaced by a shared batched pass over the system schema with a separate TTL per
application, age measured from completion, preservation of live workflow dependencies, and cleanup
of checkpoints in the business database. The default period is one hour. The full mechanism and the
limits of its guarantees are described in [[specs/docs/architecture/dbos-history-retention]].

## 4. The connection budget is much larger than a single DBOS pool

| Pool                            | Configured maximum per instance of the corresponding module |
| ------------------------------- | ----------------------------------------------------------: |
| DBOS executor system pool       |                                                          24 |
| Registry DBOSClient             |                                                          16 |
| Registry queueClient            |                                                          16 |
| Registry advisory locks         |                                                           8 |
| Workflow Control                |                                                          10 |
| Shared bootstrap business pool  |                                                          30 |
| Shared transactional datasource |                                                          20 |

For a runtime with an executor, the sum of the Registry/DBOS system pools is 64. With Workflow
Control, 74; together with the monolith's two main business pools, 124 configured slots. Additional
service pools, separate LISTEN connections, and temporary connections at startup are counted
separately. These are capacities, not the number of actually open connections: pools create
connections on demand, and queueClient is used primarily when initializing queues.

In the local compose, `max_connections=200`. Two runtimes with an executor and two main business
pools have a total potential budget of 228 even without Workflow Control. This illustrates the risk
of co-location; it is not a statement about the actual cluster configuration.

Recommendation: compute the budget for the real topology and for each PostgreSQL instance; reserve
headroom for administration and migrations. Check whether a long-lived queueClient is needed and how
large it should be. Do not raise max_connections or all pools at once without measuring waits.

This item is not yet a confirmed defect: a pool's configured maximum is not the number of
permanently open or busy connections. The next change to pool sizes must be based on measured
saturation, wait events, and connection acquisition latency, separately for each runtime role.

Sources:
[two clients and locks](../../../packages/workflow-runtime/src/registry/WorkflowRegistry.ts),
[bootstrap pool](../../../services/bootstrap/src/main.ts),
[PostgreSQL compose](../../../docker-compose.yml).

## 5. Queue limits do not set an overall budget for the whole system

`aggregate_mutations`, `projection_updates`, and the Events queues set global/worker concurrency 32
and partition concurrency 1. But `background_operations`, `background_maintenance`, and
`bulk_operations` limit only the partition: one workflow per key, with no overall global/worker
concurrency. Different projects and operations produce different keys, so the number of active
workflows grows with their count.

`max_concurrent_queue_dispatches=8` limits parallel queue dispatch, not the number of running
workflows. Direct workflows are also not bounded by these queues.

For partition-concurrency=1 without an overall limit, the installed SDK has a batched dequeue with a
cap of 8192 per pass. This is a limit on a single fetch, not an overall cap on active workflows.
Adding an overall limit in the current SDK switches the queue to a different dequeue path, so the
cost of such a change must be measured. For queues with both an overall limit and partitions, a more
expensive contention for the shared budget is used, including SERIALIZABLE in the reviewed SDK.

Replicas repeat polling, and paused queues do not perform readiness claims.

Recommendation: introduce a meaningful overall budget for background execution while preserving
partition serialization, and align it with the business pool, the DBOS pool, and external APIs. The
architecture documentation on global concurrency semantics diverges in places from the installed
SDK; base calculations on the actual implementation and verify the applied queue settings.

This is the next system-level problem after the eliminated sources of superlinear load. However,
mechanically adding the same `globalConcurrency` to all three queues is not acceptable: combining
global and partition concurrency switches the installed SDK to a different, more expensive dequeue
path. First obtain a baseline, then choose an overall budget per PostgreSQL instance and distribute
it among runtime replicas and queue groups. Pool sizes and the number of workers are tuned after
that, not used as a substitute for admission control.

Sources: [queues](../../../packages/service-config/src/aggregate-queue.ts),
[SDK dequeue](../../../node_modules/@dbos-inc/dbos-sdk/dist/src/wfqueue.js).

## 6. The Control Plane transport polls for a response every 50 ms — fixed

At the time of the original review, the dispatcher received the request via LISTEN/NOTIFY, but the
caller waited for the response with a `requestResult` loop with a 50 ms pause. With C concurrently
waiting requests, this is up to about 20C SELECT/s with fast SQL and a long wait for the response.
The limit of 256 active commands gives a theoretical scale of 5120 SELECT/s; a normal observer with
one fast request does not reach that level.

`transport_request` is an UNLOGGED table, so its changes should not be counted as regular data WAL
load. However, SQL, CPU, connections, creation of dead row versions, and the separate logged audit
remain.

Fix: completing a transport request sends a `NOTIFY` on the channel of the initiating control node.
The router waits for the notification, and reading the row once per second is used only as a
fallback for a lost notification. The dispatcher and router limits are preserved.

Source: [waiting for the response](../../../services/workflow-control/src/control/commandRouter.ts).

## 7. Local PostgreSQL logs every SQL statement

The main `docker-compose.yml` sets `log_statement=all`, with output to stdout. With thousands of
polling SELECT/s, logging itself becomes a source of formatting, output, and Docker logging driver
work. This can distort local performance measurements.

Recommendation: for a representative measurement, use agreed slow-query logging settings instead of
the full SQL log. This conclusion applies to the local compose; the settings of the remote
PostgreSQL were not checked.

In the local configuration, `pg_stat_statements` is not explicitly enabled. For the measurement
profile, enable the extension separately or use available server-side telemetry. The full SQL log
can be kept in a separate debug profile, but it must not take part in performance comparisons.

## What to fix next

The next substantive work item is an overall execution budget for `background_operations`,
`background_maintenance`, and `bulk_operations`. Currently `partitionConcurrency=1` serializes a
single key but does not limit the total number of concurrently active partitions as the number of
projects and operations grows.

Order of work:

1. Remove `log_statement=all` from the profile used for measurements and set up `pg_stat_statements`
   or equivalent server-side telemetry.
2. Take a baseline in the idle, single mutation, bulk background work, and accumulated history
   modes.
3. Based on the results, set an overall admission budget for the background queues, preserving
   partition serialization and checking the cost of the dequeue path in the installed DBOS version.
4. After introducing the budget, repeat the measurements and only then change pool sizes, the number
   of workers, and runtime replicas.

Disabling full SQL logging locally is a preparatory change, not an independent fix for the system
load. Pools without measured saturation should likewise not be considered the next candidate for
increase or reduction.

## What to measure to confirm priorities

Collect interval metrics in four modes: idle, single mutation, bulk background work, and work after
history has accumulated. Use the existing environment; running tests and a load scenario is not part
of this audit.

| Metric                                                                                     | Hypothesis being tested                                            |
| ------------------------------------------------------------------------------------------ | ------------------------------------------------------------------ |
| Delta of calls/total_exec_time/rows from pg_stat_statements, if the extension is available | Whether polling SELECT, OFFSET, observe upsert, and audit dominate |
| pg_stat_activity by datname/application_name/state/wait_event                              | Separation of system and business load, lock waits                 |
| pg_stat_user_tables: row changes, dead tuples, autovacuum                                  | Rewriting of the history projection and accumulation of garbage    |
| Sizes of tables, indexes, and TOAST                                                        | Growth of operation_outputs, workflow_status, and request_audit    |
| WAL bytes per interval and host disk/CPU metrics                                           | Physical cost of persisting results and audit                      |
| ENQUEUED/PENDING per queue, age of the oldest entry                                        | Whether executors cannot keep up or are waiting on dependencies    |
| Actual application_policy and queue settings                                               | Whether cleanup is enabled and whether limits match the code       |

After the changes made, the OFFSET history scan, the unconditional rewriting of observations, the
full audit of automatic responses, the 50-millisecond transport polling, and the unbounded cleanup
of system history have been eliminated. The remaining architectural risk is the lack of an overall
budget for some background queues. It should be addressed after baseline measurements; pools and the
number of replicas are then tuned to the actual topology.

Durable transactions are preserved. Checkpoints of existing workflows must not be deleted by age
alone; an orphaned `transaction_completion` is deleted in step with DBOS history expiry under the
contract [[specs/docs/architecture/dbos-history-retention]].
