---
tags:
  - architecture
  - scalability
related:
  - specs/docs/architecture/runtime-execution-roles
  - specs/docs/configuration/service-runtime-routing
  - specs/docs/configuration/deployment-profiles
---

# Scalability and fault tolerance

## Target unit of scaling

The unit that scales is a group of identical runtime replicas with explicitly selected services,
roles, and worker groups. API, background job executors, and the scheduler can scale independently.
A service keeps its domain boundaries regardless of the number and composition of processes. Details
are in [[specs/docs/architecture/runtime-execution-roles]].

Bootstrap separates roles; Helm creates a Deployment per runtime with a configurable replica count
and RollingUpdate. Verifying multiple replicas, disaster recovery, and external effects requires an
integration environment with PostgreSQL and Conductor; a successful build does not replace them.

## API and background jobs

Ready API replicas sit behind a shared address. Local broker calls stay in the current replica; they
are not distributed across idle processes. The API Service does not route requests to a worker or
scheduler without the API role. Subscriptions require delivering the callback to the owner of the
client connection, or coordinated cross-replica delivery and explicit reconnection behavior.

A command passes preliminary authorization and is durably enqueued in the owning service's queue. A
compatible worker picks it up from the assigned group. A temporary absence of workers leaves the
command pending and does not move execution into the API. Repeated acceptance keeps the workflow ID.

## Concurrency and recovery

A shared queue limit without partitions does not grow with the number of replicas. For a partitioned
queue, the standard DBOS limits apply within each partition, not in total across all of a process's
partitions. A partition key by itself does not provide serialization. Adding workers helps only
where work is not bounded by a shared limit, a hot partition, PostgreSQL, or an external provider.

Executors use unique executor IDs, an explicit list of queues, and a consistent execution version. A
new replica does not recover the jobs of a live executor. Losing a Pod requires confirming the loss
of ownership and recovering unfinished jobs under the previous identity. Recovery is performed with
standard DBOS facilities; the deployment ensures it is launched for an executor confirmed as lost. A
random new ID and different application names do not by themselves solve recovery and queue
isolation.

A version upgrade preserves the execution path of already accepted jobs. On shutdown, the process
first stops accepting new work, then waits for active work for a bounded time; unfinished jobs are
kept for recovery. A lost response means an unknown outcome, not a proven rollback.

## Scheduler and replica state

Scheduler replicas use a stable identity of the schedule, processing scope, and period. A local
running flag and a unique `Date.now()` do not protect against a duplicate scheduled job. Idempotency
of external effects remains mandatory even with a single scheduler.

Local caches are checked for cross-replica invalidation or an acceptable refresh delay. Rate
limiting, if it is shared for a client or project, uses a shared atomic counter. A request-scoped
DataLoader does not become a shared source of truth.

## Resource budget and observability

When increasing replicas, the sum of all connection pools is accounted for, including the shared
pool, the DBOS transaction datasource, its system database, and additional service pools. The number
of API replicas is not a safe multiplier of PostgreSQL throughput.

For the API, latency, errors, and load are assessed; for workers, queue age and size, execution
time, number of active jobs, and provider limits. Duplicate scheduled runs, recovery, job versions
without compatible executors, and the connection budget are observed separately. Correlation
identity links the API, workflows, and outgoing calls without exposing secrets.
