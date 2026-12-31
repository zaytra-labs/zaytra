---
tags:
  - architecture
  - runtime
  - worker
  - scheduler
related:
  - specs/docs/configuration/service-runtime-routing
  - specs/docs/configuration/bootstrap-config
  - specs/docs/architecture/scalability
  - specs/docs/packages/service-runtime/service-broker
---

# Execution roles and background job groups

## Decision status

The role-based topology is implemented in service-config, bootstrap, and the broker. Workflow
catalogs, explicit queues, worker selection, and the scheduler replace the former assignment of a
service to a single process. Local, E2E, and Helm configurations use the new format without backward
compatibility. Contracts `v9r0` and `h8z0` remain the normative basis; the status of the canonical
specs is not revised by this change.

## Model

| Concept      | Responsibility                                                     |
| ------------ | ------------------------------------------------------------------ |
| Service      | Owns the domain, data, actions, and workflows                      |
| Role         | Defines process behavior: `api`, `worker`, `scheduler`             |
| Worker group | Groups the queues of one service by the nature of the work         |
| Runtime      | Defines an identical set of roles and services for a replica group |
| Replica      | A concrete process with a unique instance identity                 |
| Labels       | Used by infrastructure for selectors, metrics, and placement       |

A service does not get one fixed type: Media may have an API and several background job groups.
Splitting execution does not create new business services and does not permit access to other
services' tables. A single runtime may combine roles and services for a compact local run.

## Roles and declarations

- `api` serves GraphQL and incoming actions, accepts durable commands, and provides status and
  result. Regular commands, including create, are executed directly through DBOS by default; root
  update/delete and background jobs are handed off to the assigned queues.
- `worker` receives jobs only from its assigned groups. Outgoing broker calls, readiness, and
  metrics are available, but the incoming API requires a separate `api` role.
- `scheduler` initiates scheduled commands through the owning service. Multiple replicas use one
  launch identity per schedule, scope, and logical period.

A group's name is scoped within the service: `media/imports` and `notifications/imports` are
distinct. A service declaration specifies either `direct` mode with the `api` group and no queue, or
`queued` mode with a group and a queue, plus the required modules and the concurrency contract.
Placement selects groups but does not override the mapping. Each group has one execution runtime
with any number of replicas. Unknown assignments are rejected at startup.

Shared domain components, the incoming API, executing modules, and schedules are separated in the
composition. Importing shared components does not start other roles through lifecycle hooks.
Workflow acceptance metadata is available to the API without starting the executing module; the
operation catalog does not require an incoming listener on every worker.

## Routing

```text
Client / other service → owning API → action handler
                                    → durable queue → group worker
Scheduler → owning API              → durable queue → group worker
Worker → broker.call → owning API of the target service
```

A service has one API route to the load-balanced address of ready API replicas. The broker selects
the runtime and the load balancer selects the replica; even round-robin of every request is not
guaranteed. A local action is allowed only if the current runtime has the API role of the target
service. Loading a domain module in a worker does not permit bypassing the API route.

A direct command without an explicitly selected queue is started via `DBOS.startWorkflow` on the API
replica that accepted the request. No separate application command queue is created. Idempotency,
admission proof, transactional steps, and recovery are preserved. The API registers direct command
executors before becoming ready.

`queueName` in a direct workflow call selects the queue for that particular run. The workflow/queue
route table contains only assignments to worker runtimes that load the workflow's service. Each
worker loads the direct workflows of its services; before DBOS launch, the presence of executors for
the available routes is checked. `queued` mode keeps a fixed assignment. The selected application
name and queue are stored in the signed admission proof and verified during recovery. A retry with
the same identity returns the original execution without moving it to another queue. For shared
background queues, a direct call passes the scope through `partition`.

A `queued` job is accepted through `DBOSClient.enqueue`; DBOS selects a worker of the assigned
group. The absence of workers does not move its execution into the API. A child workflow passes
through the acceptance contract and keeps a deterministic identity.

Update and delete of an existing root aggregate in all services use the single `aggregate_mutations`
queue owned by bootstrap. Services declare workflows of the `mutations` group but do not register
this queue. The registry builds the final partition key as a JSON array
`[service, localAggregateKey]`; the local key contains the instance or tenant scope, type and ID of
the root aggregate and is the same for update/delete of the same object.

All groups using the shared queue are assigned to one runtime — the aggregate mutations executor
pool. Each of its replicas loads all these services and workflows; partially distributing groups
across different runtimes is rejected before startup. Bootstrap registers the queue and adds it to
`listenQueues` exactly once. The check for registered executors is performed before DBOS launch. In
Helm, the `aggregate-workers` runtime has only the `worker` role and two replicas by default; the
replica count is set via `runtime.deployments.aggregate-workers.replicas`. The local and E2E
monolith combine this pool with the other roles. API owners and broker routes are preserved.

Regular background workflows of the `operations` group in all services use a second shared queue,
`background_operations`, also owned by bootstrap. Services assign workflows to this queue but do not
declare it locally. The queue does not belong to a single DBOS application: the runtime is
determined for each workflow by the unique owner of the service/group pair and is stored as
`applicationName` on enqueue. Therefore specialized runtimes can listen to one physical queue,
register only their own executors, and not claim workflows of another application.

Each workflow of the shared background queue must declare
`partition: global | organization | project`. The registry automatically extracts the single
`organizationId` or `projectId` from the durable input or the trusted authorization context. Passing
`queuePartitionKey` manually is not allowed. The key has the form `[workflowName, scope, scopeId]`,
and for `global` — `[workflowName, "global"]`. The name of a global operation ends with `Global`,
and the name of the executor class with `GlobalWorkflow`; this is checked before startup.

All maintenance workflows similarly use the shared `background_maintenance` queue owned by
bootstrap. Services only assign workflows of the `maintenance` group to it; routing by application
allows groups of different services to be placed in separate or combined runtimes.

Synchronous wait chains that return to the shared aggregate queue are rejected by the validator,
including cross-service and transitive dependencies. Bulk workflows of all services use the shared
`bulk_operations` queue and the same workflow-level scope contract. Twelve shared queues are owned
by bootstrap. Services assign workflows to shared queues; local queues for individual services and
workflows are not declared.

If a parent and a descendant use the same non-partitioned queue, or the same partition with a shared
key, a waiting parent can occupy the slot the descendant needs. Declaration validation rejects such
a topology. Increasing the number of replicas does not remove a shared-limit deadlock.

A worker and a scheduler can represent their service in outgoing calls. The transport checks the
role and service assignment, and the target operation performs its own authorization. Event
provenance and App provenance are granted separately to the authorized Events and Apps roles. Roles
do not expand the tenant context and do not replace authorization during execution and recovery.

## DBOS and recovery

Queue consumption is limited to an explicit list, including queues from service declarations.
Registering only the selected queues does not prevent the SDK from automatically discovering the
rest. `listenQueues` must express the full allowed set, and recovery must respect the same
boundaries.

All roles share `workflows.instance_id`. An API and a worker with different deployment IDs cannot
accept each other's workflow contexts. A replacement executor restores the original caller, scope
and grant when running a child or compensating a step.

Each runtime uses the DBOS application name `<workflows.app_name>--<runtimeName>`. Replicas of one
runtime share the application name and an explicit execution version but have unique executor IDs. A
queue is registered with its owner's application name, and the API specifies it on enqueue. DBOS
recovers interrupted workflows on restart of the same executor ID and application version.

Separating applications is also necessary for the API: DBOS recovers direct workflows through an
internal queue that an empty `listenQueues` does not exclude. Thanks to the application name, its
consumers remain only the replicas of the assigned runtime with the required executors. The API
calls `DBOS.launch` even without the worker role; `listenQueues` contains only the explicitly
assigned background queues.

The standard DBOS 5.9.0 queue limits are used. `globalConcurrency` sets the overall queue limit,
`workerConcurrency` the overall per-executor limit, and `partitionConcurrency` and
`partitionWorkerConcurrency` apply within a single partition.

The shared queues `background_operations`, `background_maintenance`, and `bulk_operations` use the
`workflow` strategy. The full workflow name remains part of the key, so a parent and a child of
different types do not hold each other's slot. The scope adds a global, organization, or project
area to it. All three queues use `partitionConcurrency: 1` and `partitionWorkerConcurrency: 1`: one
type of work is serialized within its scope, while different projects and organizations run in
parallel. There is no overall queue limit.

`projection_updates` uses routing by workflow: the overall and worker concurrency are 32, both
partition limits are 1. The registry adds the service to the explicit key: `[service, localKey]`.
Different operations of one projection on the same entity keep the shared entity key. All kinds of
projections share the queue's overall budget.

Events uses three service queues: `event_dispatch`, `event_delivery`, and `event_handler_attempts`.
Each has overall and worker concurrency of 32. `event_dispatch` is not partitioned: the organization
coordinator is unique thanks to deduplication and does not sleep in the queue. Pages, their summary
and the follow-up of a coordinator run as direct workflows. `event_delivery` and
`event_handler_attempts` have both partition limits equal to 1; single deliveries are partitioned by
subject, batch deliveries by action. The first handler attempt runs as a step inside
`events.deliver` and occupies an `event_delivery` slot; only retries go to `event_handler_attempts`.
Page acceptance is performed by the page's transactional step: an atomic claim locks only the
selected rows and skips those already taken.

Explicit partitioned queues both cap overall concurrency at 32 and set a local partition limit.
Aggregate mutations use `partitionConcurrency: 1` and `partitionWorkerConcurrency: 1`, so operations
on one aggregate are serialized while different aggregates run in parallel within the overall
budget.

The scheduler uses a stable logical-period key. Using `Date.now()` as the unique part of each
replica's key does not eliminate duplicate runs. Idempotency of external effects and transactional
steps is preserved regardless of the number of executors and schedulers.

## Deployment

The replica count, resources, and autoscaling are set by the deployment layer. A process role does
not require a separate physical Kubernetes Node; separate node pools are needed when resource
requirements justify them. The API Service selects only ready API replicas. Labels reflect the
topology and do not grant permissions.

Readiness and shutdown take the role into account. The API stops accepting commands, the worker
stops taking jobs; DBOS waits for work to finish within `drain_timeout_ms` before closing
connections; unfinished work is kept for recovery. An upgrade preserves compatible execution of
already accepted jobs rather than simply replacing all workers with the new version.

The scaling budget accounts for all PostgreSQL pools, the DBOS system database, queues, and provider
limits. Upload status queries read shared job state across replicas. Local caches and rate limits
are checked separately for consistency across replicas.
