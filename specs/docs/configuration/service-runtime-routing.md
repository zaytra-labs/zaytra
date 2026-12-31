---
tags:
  - architecture
  - configuration
  - runtime
  - broker
related:
  - specs/docs/configuration/bootstrap-config
  - specs/docs/architecture/runtime-execution-roles
  - specs/docs/packages/service-runtime/service-broker
---

# Service placement and runtime routing

## Role topology

The topology separates the service, the role and the worker group; the rationale is in
[[specs/docs/architecture/runtime-execution-roles]]. `zaytra.yml`, the Zod schema and bootstrap use
`runtimes`. The old assignment of an owner for a whole service has been replaced without a
compatible fallback.

## Target configuration shape

```yaml
global:
  environment: production
  runtime: ${ZAYTRA_RUNTIME}
  instance: ${ZAYTRA_INSTANCE}

services:
  media: {}
  iam: {}

runtimes:
  core-api:
    services: [iam, media]
    roles: [api]
    broker:
      base_url: http://core-api:10000

  media-import-workers:
    services: [media]
    roles: [worker]
    worker_groups: [imports]

  maintenance-workers:
    services: [iam, media]
    roles: [worker]
    worker_groups: [maintenance]

  scheduler:
    services: [iam, media]
    roles: [scheduler]
```

The example shows placement only. Databases, GraphQL ports, S3 and other resources remain in the
service settings. `worker_groups` sets a non-empty list of groups at the runtime level and applies
to all of its `services`. For a specific service, the intersection of this list with the groups from
the service declaration is selected; a group that the service lacks is a noop. A group that no
service of the runtime declares is rejected as unknown. Without the `worker` role, `worker_groups`
is not set. `roles` applies to all listed `services`; different role sets are expressed as different
runtimes. A local monolith may declare all three roles and list all required groups once.

`ZAYTRA_RUNTIME` selects the entry and overrides `global.runtime` before validation. The runtime
name is not a replica ID. All replicas receive the same assignments; their count and resources are
set by the deployment layer, not by the business configuration.

Set `workflows.instance_id` to one stable identifier per deployment. All API replicas, workers and
schedulers in the deployment share it. The deployment template reads it from
`ZAYTRA_WORKFLOW_INSTANCE_ID`. The broker uses it for workflow admission and command identity. Keep
it unchanged across restarts and replica replacements. A project App installation has its own
`installationId`.

`global.instance` sets a stable human-readable name for a specific runtime instance and can be
overridden via `ZAYTRA_INSTANCE`. Concurrently running instances of the same runtime must have
different names. The DBOS executor gets the identifier `<runtime>:<instance>`, so restarting the
same instance with unchanged `instance` and `execution_version` recovers its unfinished workflows. A
local monolith uses `instance: local`. Swarm sets a stable executor slot through `ZAYTRA_EXECUTOR_SLOT` independently of the task ID.

## Operations and capacity

Place the `operations` API and scheduler with infrastructure services. Its `mutations` workers
consume `aggregate_mutations` and its `operations` workers consume `background_operations`. The
Admin subgraph serves organization capacity. The generated `ops-routes.json` manifest maps each
operator root to its service. Rebuild the schemas when a route changes.

The following fragment places a ceiling on the number of organizations and on projects per
organization. The initial settings replace the unlimited organization default. The initial profile
keeps the first free version within the project ceiling.

```yaml
services:
  operations:
    ceilings:
      iam.organizations: 100
      iam.projects: 4
    initialLimits:
      iam.organizations: { kind: GAUGE, unit: count, mode: HARD, value: 100 }
    initialProfile:
      iam.projects: { kind: GAUGE, unit: count, mode: HARD, value: 4 }
```

These initial values apply at first startup. Later edits go through the Ops API. A new declaration
can add a default to instance settings or a new free version. Existing assignments keep their
version. If a required term has no default, publish a complete profile and assign it explicitly. A
missing term blocks increases for that gauge.

Use `freshnessSeconds` to set the observation age threshold (120 seconds by default). The operator
view distinguishes installation lag from failed delivery and stale measurements. `integrations`
lists the broker services permitted to read and assign profiles for organizations. The default list
is empty.

## Route resolution

From the assignments, one API runtime per service and one runtime per worker group are derived. An
API requires an absolute HTTP or HTTPS broker address. A background runtime is not assigned an
inbound broker; readiness and metrics are configured separately.

`broker.call` and the acceptance of `broker.startWorkflow` resolve the API owner. Locality is
determined by matching the API owner, not by the service being present among the worker modules. A
direct workflow runs in the API runtime; a background workflow is routed by its assigned queue.
Status and result are not tied to the replica that accepted the command.

An explicit `broker_name`, for example `notifications.broker_name: notification`, defines the
logical prefix. The service remains the single owner of the prefix when it has several roles and
replicas. Credentials verify the runtime's right to represent the service in the assigned role; an
outbound call does not grant the right to serve the inbound API.

## Topology validation

- Unknown services, roles, groups and empty assignments are rejected before startup.
- A service has exactly one API runtime; several replicas of it are allowed.
- A workflow has an explicit `direct` or `queued` mode; a background group has one execution
  runtime.
- Regular commands, including create, use `direct`, the `api` group and have no queue.
- Aggregate update/delete use an explicit aggregate partition key. A specialized queue is allowed
  only for a separate worker group, a bulk/import/index workload, a rate limit or another confirmed
  concurrency contract.
- An API runtime has a single broker endpoint for all of its services.
- Only enabled API listeners take part in the service port check; utility ports are checked for each
  role. A disabled API does not start a listener on a random port.
- An explicit queue list limits which background jobs are received. In a workflow-routed shared
  queue, several runtimes may listen on the same physical name, but each claim is limited by the
  DBOS `applicationName` computed from the owner of the service/group pair. The DBOS application of
  each runtime isolates execution and recovery, including the internal queue of direct commands.
- Unavailability of a replica does not change the owner and does not create a local fallback.

## Shared worker pools

The `aggregate_mutations` queue is declared by the bootstrap infrastructure. All service `mutations`
groups that contain its workflows must be assigned to one runtime. Its replicas load all the
corresponding executors and compete for jobs of the shared queue. These groups cannot be split
between different runtimes: the validator rejects an incomplete consumer of a shared queue.

In `deploy/runtime/config.yaml` these groups are assigned to `aggregate-workers` with the `worker`
role; the other background groups to `background-workers`, and API and scheduler to `monolith`. The
replica count is set in the environment profile. The local and E2E `monolith` runtime combine the
groups in a single process. Each replica uses its own executor identity, and the app name, execution
version and system database shared within the runtime. DBOS recovers on executor restart, and shutdown
stops receiving jobs before dependencies are closed.

The `background_operations` queue is also declared by the bootstrap infrastructure. It combines the
regular background workflows of the `operations` group of all services. Each workflow declares the
scope `global`, `organization` or `project`; the registry automatically builds the partition key
from the full workflow name and the durable tenant identity. The queue is registered without an
application owner. Each `service/operations` pair is assigned to exactly one runtime, and enqueue
stores the application of that runtime in the workflow row. Therefore several specialized runtimes
listen on the same physical queue name but claim only their own workflows. Most service declarations
do not register their own `*_background` queues. Events is the exception: dispatch, delivery and
handler retry are split across `event_dispatch`, `event_delivery` and `event_handler_attempts` (the
first attempt is a step inside delivery), so that a waiting parent does not exhaust the child queue
budget. All three queues have a total and a per-worker budget of 32. `event_dispatch` is not
partitioned: a single coordinator per organization is ensured by deduplication. Deliveries and
attempts have a partition concurrency of 1: a single delivery is partitioned by type, action and
subject, and a batch delivery by action.

The `background_maintenance` queue follows the same model and combines the workflows of the
`maintenance` group of all services, using the same scope contract and workflow-level application
routing. Service declarations do not register local maintenance queues.

The `bulk_operations` queue combines the bulk workflows of all services and uses the same scope
contract. Within each partition, at most one workflow runs at a time; different projects,
organizations and workflow types run in parallel without a shared queue limit. It also uses
workflow-level application routing, so the `operations` groups of different services may belong to
specialized runtimes. The bootstrap registry has five shared queues: `aggregate_mutations`,
`background_operations`, `background_maintenance`, `bulk_operations` and `projection_updates`.
Service declarations assign workflows to these queues; Events additionally owns three specialized
delivery queues.

`projection_updates` combines projection updates with a single budget of 32 and serialization by an
explicit partition key. The key includes the service and the local projection domain; different
operations on the same projection entity use the same key.

Worker specialization is defined only by `runtimes.<name>.services` and
`runtimes.<name>.worker_groups`. For example, a runtime with `services: [media, notifications]` and
`worker_groups: [operations]` registers the executors of the `operations` group of both services, if
the corresponding service declares it, and receives from the shared `background_operations` only the
rows routed to its DBOS application. Other runtimes may listen on the same queue at the same time. A
single service/group pair cannot be assigned to two runtimes.

### Per-entity isolation of long-running operations

The following workflows add a discriminator to the key of their project or organization. Within a
single key, concurrency stays at 1. Different entities may run concurrently; waiting for an external
response or a retry does not block the tenant's other entities.

| Workflow                                          | Discriminator field                                                         |
| ------------------------------------------------- | --------------------------------------------------------------------------- |
| `notifications.deliver`                           | `deliveryId`                                                                |
| `notifications.deliverProvider`                   | `orderingKey = JSON.stringify([delivery.deliveryId, route.installationId])` |
| `media.fileHardDelete`, `media.fileDeleteCleanup` | `fileId`                                                                    |

The composite `orderingKey` is built before enqueue and stored in the input. The executor checks
that it matches the operation identity before any side effects. The JSON array rules out collisions
when individual values contain separators.

The workflow name remains part of the partition: these keys do not replace transactional locks
between different operation types on the same entity. No shared limit is introduced for a queue with
waiting parents and children: filling all slots with parents can stall the execution of children.
External provider limits must be applied to the calls themselves, not to sleeping coordinators.

Stopping the executor calls `DBOS.shutdown` with the configured workflow completion timeout. The SDK
first disconnects event receivers, then waits for running workflows and closes resources. There is
no separate `DBOS.deactivateEventReceivers` call in the public API of the vendored SDK; bootstrap
uses a single lifecycle call, `WorkflowModule.onModuleDestroy`, for this sequence.
