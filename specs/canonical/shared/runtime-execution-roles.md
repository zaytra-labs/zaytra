---
id: "v9r0"
type: shared
title: Contract of service execution roles
owners:
  - bootstrap
  - service-runtime
  - dbos
related:
  - "[[specs/docs/architecture/runtime-execution-roles]]"
tags:
  - runtime
  - worker
  - scheduler
---

## Requirements

### BR-z0r1 — Service, process role, and placement are separate

A service must retain ownership of data, operations, and business rules regardless of placement.
Each runtime must explicitly declare a non-empty set of services and a non-empty set of roles from
`api`, `worker`, `scheduler`. One service may be present in several runtimes with different roles.
Labels and arbitrary tags must not grant roles, call permissions, or the right to execute a queue.

#### SC-z0r1 — Splitting one service into roles

Media is assigned to an API runtime and to a separate worker runtime. Both use the Media service
contract, but the first serves its API and the second executes the assigned background tasks. Adding
the `api` label to the second runtime does not expose the API and does not change the call route.

#### SC-z0r2 — Unknown role

A runtime declares a role that is not in the allowed set. Topology validation rejects the
configuration before a listener is opened and background jobs are received.

### BR-z0r2 — The API accepts requests and durable commands

The `api` role must serve the service's declared GraphQL and broker actions, accept workflow start
requests, and provide their status and result. Ordinary commands without an explicit queue choice
must be executed directly in the API runtime via DBOS; when a compatible queue is chosen, by its
worker. Root mutations and background tasks must go to the assigned queues. A process with only the
`api` role must not receive jobs from these queues or start schedules. Waiting via `runWorkflow`
does not change the selected mode.

#### SC-d7p4 — A direct command without a background executor

The API accepts an ordinary create command while workers are stopped. The command is executed via
DBOS in the API runtime and returns a result. A retry with the same idempotent identity does not
create a second entity.

#### SC-z0r3 — The API accepts a job without an available executor

The Media API accepts an authorized import command while workers are temporarily absent. After
durable enqueueing, the identifier of the accepted job is returned. The job remains pending, the API
does not perform the import locally; a compatible worker receives the same job after it starts.

### BR-z0r3 — A worker executes only explicitly assigned groups

The `worker` role must receive jobs only from the queues of groups explicitly assigned to this
runtime. The runtime's group list must apply to all services assigned to it: for each service, only
the groups present both in the runtime list and in the service declaration are executed. A group
that a particular service does not have must be a noop and must not grant the right to receive its
jobs. Shared queues must route jobs to the runtime assigned to the workflow's service and group. The
aggregate root mutation queue requires a single runtime: each of its replicas loads the full set of
executors of the assigned groups. Each declared background unit of work must have exactly one
assignment to a group and a queue. A group not declared by any service of the runtime, a missing
assignment, or incompatible queue ownership must be rejected before readiness. Automatic discovery
of queues in the shared database must not expand the allowed set.

#### SC-z0r4 — A foreign queue is visible in the shared database

A Media worker of the `imports` group sees Media maintenance jobs and Notifications delivery jobs in
the shared system database. It does not receive those jobs even if it knows the queue names. A
shared name of a shared queue does not grant the right to receive jobs routed to another runtime.

#### SC-z0r5 — A group is not declared by a service

A runtime is assigned Notifications and Media and selects the `imports` group. Media declares this
group, and Notifications does not. The runtime loads the Media `imports` executors, does not load
such executors for Notifications, and does not receive Notifications jobs of this group.

#### SC-v3n8 — A group is not declared by any service of the runtime

A worker runtime selects a group that is absent from the declarations of all services assigned to
it. Topology validation rejects the configuration before queues are registered, jobs are received,
and readiness is declared.

### BR-z0r4 — A background role does not provide an inbound API

Processes with only the `worker` or `scheduler` roles must not serve GraphQL, inbound broker
actions, or the service's command acceptance endpoint. Outbound broker calls and auxiliary readiness
and metrics endpoints are allowed. Shared domain components may be used by all roles without
implicitly starting a listener, workers, or schedules of another role.

#### SC-z0r6 — A worker calls an action of its own service

A Media worker loads shared Media components and calls its action through the broker. The call is
routed to the Media API runtime. Having the implementation in the worker's memory does not allow a
local bypass of the API route.

### BR-z0r5 — The scheduler only initiates idempotent work

The `scheduler` role must initiate scheduled commands through the service owner's contract and must
not execute their bodies. The identity of a scheduled run must be determined by the schedule, the
processing scope, and the logical period, without a replica identifier or the random time of its
wake-up. A repetition of one run from several replicas must correspond to a single durable job.

#### SC-z0r7 — Two replicas start the same period

Two schedulers, a few milliseconds apart, initiate Media cleanup for the same hour and the same
processing scope. Both attempts get the identity of the same job; no second independent pass is
created because of the difference in wake-up time.

### BR-z0r6 — Co-locating roles preserves queue semantics

A runtime may explicitly combine several roles. Co-location must preserve the authorization,
idempotency, queue assignment, and concurrency rules of separate placement. A unit of work with a
queue mode must go through that queue even when the API and a suitable worker are in the same
process. Ordinary commands without an explicit queue choice are executed directly via DBOS in the
API role. A group may be executed by several replicas of one assigned runtime; two different
runtimes must not implicitly compete for ownership of the same group.

#### SC-z0r8 — A shared local process

One runtime declares all three roles and all Media groups. The API accepts an import, the scheduler
enqueues a scheduled cleanup, and the worker receives both jobs through their queues. Moving the
worker to a separate runtime does not change the identity of the commands or their public results.

#### SC-z0r9 — Two assignments of the same group

Two different worker runtimes declare the same Media group. Topology validation rejects the
ambiguous assignment. Several replicas of one worker runtime with the same set of groups are
allowed.

### BR-z0r7 — Waiting for a child workflow does not block the queue

Queue assignments and concurrency limits must ensure that supported chains of synchronous waiting on
child workflows complete. A parent must not hold the only available slot that the awaited child
needs, including within a single partition. The requirement applies to cross-service chains and to
the minimum allowed concurrency limits. The direct mode of an ordinary command must not cancel the
check of transitive dependencies between queues.

#### SC-z0ra — Parent and child at minimum concurrency

A parent workflow waits for the result of a child. They are assigned to different queues, each with
a limit of one concurrent job. With one compatible worker replica, the child passes through its
queue, completes, and lets the parent complete; the parent's waiting does not occupy a slot of the
child's queue.

### BR-a8m5 — The shared mutation pool is ready only with the full set of executors

The shared aggregate root mutation queue must be served by one assigned runtime with any number of
replicas. Each replica must have executors for all workflows assigned to this queue before it starts
receiving jobs. An API-only runtime must not receive jobs from the shared queue.

#### SC-a8m5 — An incomplete pool is rejected before jobs are received

The IAM and Notifications root mutation groups are assigned to different runtimes although they use
the same queue. Topology validation rejects such placement. If the groups are assigned to one
runtime but one of the executors is not registered in a replica, that replica's startup fails with
an error before jobs are received and readiness is declared.

#### SC-a8m6 — Several replicas of the shared pool

Two replicas of one worker runtime load all root mutations and receive jobs from the shared queue.
Operations on different aggregates may execute on different replicas. Operations on the same
aggregate do not execute concurrently regardless of the number of replicas. The API runtime accepts
commands into the same queue but does not receive them for execution.

### BR-d7p5 — Recovery preserves the assigned runtime

Direct and background workflows must be recovered only in the assigned runtime, among its compatible
replicas. The shared system database must not allow a foreign role to receive a job from the
internal DBOS recovery queue.

#### SC-d7p5 — Loss of an API replica

An API replica stops after a durable step of a direct command has completed. DBOS recovers it when the same executor ID and application version restart in that API runtime. A background worker does not receive this
command; the completed step is not repeated.

### BR-q8c1 — Background execution uses a closed list of shared queues

The shared queues for background workflows must be only the following five queues, owned by
bootstrap:

- `aggregate_mutations`;
- `background_operations`;
- `background_maintenance`;
- `bulk_operations`;
- `projection_updates`.

A service may assign workflows to these queues but must not declare a queue with the name of a
shared queue. A service's own queue must be declared only in its declaration, belong to one of its
groups, and have no second owner. A declaration or bootstrap registration that violates these rules
must be rejected before the runtime starts and jobs are received. Apart from the shared root
mutation queue, queues must support separate placement of executors by service and group without
receiving other services' jobs.

#### SC-q8c1 — Shared queues with separate executor placement

Media and Notifications are assigned to their own worker runtimes, and both assign workflows to the
`background_operations` queue. The system uses one physical queue without duplicating service
declarations. Media jobs are routed to the Media executor, and Notifications jobs to the
Notifications executor. The API runtime does not receive these jobs.

#### SC-q8c3 — A service declares a shared queue

A service declaration declares its own `bulk_operations` queue or a queue already owned by another
service. Topology validation rejects startup before the queue is registered, a listener is opened,
and jobs are received.

### BR-q8c2 — Projections share a budget and preserve partition isolation

Projection updates must use `projection_updates` with a shared limit of 32 concurrently executing
jobs and a limit of one job per partition. Keys must isolate services and projection domains.
Different operations of one projection on the same entity must share a partition.

#### SC-q8c2 — Projections do not mix partitions

Within one project, an update and a deletion of the same projection entity arrive along with updates
of other entities. Operations on the same entity execute sequentially, and operations on different
entities execute in parallel. All jobs together respect the shared limit of 32. Matching local keys
of another service do not block these jobs.
