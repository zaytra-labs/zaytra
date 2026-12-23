---
id: "h8z0"
type: shared
title: Runtime horizontal scaling contract
owners:
  - bootstrap
  - service-runtime
  - dbos
depends_on:
  - "[[specs/canonical/shared/runtime-execution-roles]]"
related:
  - "[[specs/docs/architecture/scalability]]"
tags:
  - runtime
  - scaling
  - dbos
implementation:
  - packages/workflow-runtime/src/registry/IntegrationAdmission.ts
  - e2e/tests/platform/billing-load.spec.ts
---

## Requirements

### BR-z1r1 — Replicas preserve the logical placement identity

Replicas of one runtime must have identical service, role, and group assignments but different
instance identifiers. A single API route must address the group of ready API replicas. Workers and
schedulers must not join this group without the `api` role. The broker must not require pinning an
ordinary action to a specific replica or promise even round-robin distribution of requests.

#### SC-z1r1 — Requests are served by different replicas

Two Media API replicas serve consecutive calls through a shared address. A change of the receiving
replica does not change the tenant context, the operation contract, or the idempotency key. A Media
worker does not receive an inbound action through this address.

### BR-z1r2 — Executors have a unique identity and safe recovery

Concurrently running DBOS executors must have unique executor IDs. Increasing the number of replicas
must not trigger recovery of a live executor's jobs. After the loss of an executor is confirmed, its
unfinished jobs must be available to a coordinated recovery mechanism that preserves the workflow ID
and completed transactional steps. A change of ID when a Pod is replaced must not leave jobs
unrecovered; the previous executor must not continue committing competing results after ownership is
transferred. Retries of external effects must preserve the idempotent identity rather than rely
solely on executor ID uniqueness.

#### SC-z1r2 — Adding a replica during execution

The first worker executes a long-running job, then a second one starts. The second worker does not
recover the first worker's job as lost and receives only the work available to it.

#### SC-z1r3 — Replacing a crashed executor

A worker stops after committing a transactional step and before the job completes. The new Pod has a
different executor ID. The recovery mechanism hands the job to a compatible executor with the same
workflow ID; the completed step does not create a duplicate domain record, and the external effect
uses the previous idempotency key.

### BR-z1r3 — Job compatibility is not determined by the process name

Accepting and executing a workflow must use a consistent application identity, contract version, and
operation metadata. The runtime name, role, replica number, and set of loaded modules must not by
themselves make a job unavailable to the assigned worker. An incompatible version must not execute
the job; an upgrade must keep a compatible executor or an explicit recovery path for already
accepted jobs.

#### SC-z1r4 — The API and the worker load different modules

The API and the worker of one service start with different roles and module sets. A job from the API
is received by a compatible worker, and automatic version computation from the module set does not
leave it in the queue forever.

#### SC-z1r5 — Version upgrade with a non-empty queue

Before an upgrade, the queue contains jobs of the old version. New incompatible workers do not
execute them; the deployment keeps executing the old version or performs coordinated recovery before
the last compatible executor is removed.

### BR-z1r4 — The scope of concurrency limits is declared explicitly

The contract of each queue must explicitly define the scope of the configured concurrency limits:
the whole queue or a single partition, total across replicas or per executor. Increasing the number
of replicas must not increase a limit defined as total across replicas or break the established
serialization. A partition key without a concurrency limit must not be treated as a guarantee of
sequential execution. A limit of a single partition must not be presented as a total limit over all
partitions of an executor.

#### SC-z1r6 — The total limit is preserved when scaling

A queue without partitions allows two concurrent jobs in total. After the number of workers is
increased from one to three, no more than two jobs of this queue run concurrently.

#### SC-z1r7 — Independent partitions and serialization

A queue sets a limit of one concurrent job per document partition in total across replicas. Several
documents are processed in parallel, and two changes to the same document are not executed
concurrently regardless of the number of replicas. This limit does not restrict the total number of
different documents processed concurrently by one worker.

#### SC-b4mx — Interactive progress under integration load

Independent integrations flood multiple replicas while users edit other organizations. With a shared
budget of eight, at most eight integration mutations are outstanding, at most 32 aggregate mutations
run, and no partition runs two. Interactive writes complete while the integration backlog is
nonempty. Without integration demand 32 interactive writes can run. The exercise records interactive
latency and backlog under both conditions.

### BR-z1r5 — Readiness and shutdown take the role into account

Readiness must reflect the assigned roles and the dependencies they need. Shutdown must first
exclude the process from accepting new requests, scheduled runs, and receiving jobs, and then give
active work a bounded time to complete. An unfinished durable job must be preserved for recovery,
and a lost response must not be reported as a proven rollback.

#### SC-z1r8 — Reducing the number of workers

One replica receives a shutdown signal during a job. It stops receiving new jobs; the current one
completes within the configured time or is preserved for recovery. The remaining replicas continue
working without accepting the original command again.

### BR-z1r6 — Job status reads are independent of replica selection

An authorized status query must return the stored job state regardless of which gateway or API
replica accepts the request. A client must be able to resume reading the same job after a replica is
lost.

#### SC-z1r9 — Reading upload progress through a different replica

An upload starts through one gateway replica. A worker completes the job and the original gateway
stops. Admin queries the same job through another gateway and receives the completed result.
