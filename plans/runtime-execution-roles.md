# Review and implementation plan for the role-based runtime

> Historical plan: the Kubernetes/Helm settings and the related release/preview workflows have been
> removed. References to their implementation below describe the state as of the plan's date. The
> shared application configuration now lives in `deploy/runtime/config.yaml`.

Date: 2026-09-14. Status: plan; not implemented.

## 1. Review scope and conclusion

Reviewed 11 modified and 3 new files in `specs/` against the working `HEAD`, including untracked
files. The changes were compared with bootstrap, configuration, the broker, the DBOS adapter,
service modules and schedules, HTTP subscriptions and Helm.

The new model consistently separates the API owner from executors, forbids local bypassing of queues
and accounts for replica identity, versions, recovery and concurrency. The documentation explicitly
separates target behaviour from the current code. The lack of an implementation is not by itself a
finding against these draft specifications.

Before the contracts are accepted, the two gaps below must be closed. The plan does not change the
canonical specs, their statuses or the user's diff. The configuration format change is made without
backward compatibility, backfill or a parallel legacy mode.

## 2. Review findings

### R1 · P1 — Mandatory queues are not protected from deadlock by child workflows

Location: `specs/canonical/shared/runtime-execution-roles.md`, `BR-z0r6`; related rules:
`broker-workflow-invocation.md`, `BR-k3z7`, and `runtime-horizontal-scaling.md`, `BR-z1r4`.

Every workflow is now required to go through a queue, including child invocations. At the same time
the contract allows a parent and a synchronously awaited child in the same queue with a shared limit
of 1, or in the same serializable partition. The parent holds the slot and waits for the child; the
child waits for that slot to be released. Adding replicas does not help with a shared limit.

This affects existing chains: `media.fileGarbageCollector` awaits `media.fileHardDelete`, which in
turn awaits `media.fileDeleteCleanup`. Currently these calls do not specify a queue. Simply
assigning the whole chain to one bounded queue during the move to the new contract will cause a
deadlock. In the locally installed SDK, `system_database.js`, the `findAndMarkStartableWorkflows`
method counts `PENDING` tasks when computing the available shared limit; waiting for a child's
result does not complete the parent.

Required clarification: the acceptance requirements must guarantee progress of supported chains
under the minimum budget. Declarations must rule out waiting for a child that needs a slot held by
the parent, or execution must have explicitly defined safe semantics for releasing that resource.
The problem must not be solved by executing the child outside the queue. Add a scenario with a
parent, a child and a limit of 1, including the shared executor budget and a partition. Choose the
concrete queue layout after inventorying the call graph.

### R2 · P2 — The port conflict rule remained role-agnostic

Location: `specs/canonical/shared/runtime-process-lifecycle.md`, `BR-p5c7` and `SC-t2h6`; compared
with: `specs/docs/configuration/service-runtime-routing.md`, section "Topology validation".

The canonical spec requires unique ports for local services and rejects two services with the same
configured port. The updated documentation checks only enabled API listeners. In a worker runtime,
two services may keep identical GraphQL ports in the shared configuration without opening them. One
text requires startup to fail, the other allows such a composition. The current `validateLocalPorts`
checks all ports of the selected services, so following the old rule will keep this failure.

Required clarification: restrict the canonical check to the exclusive resources actually activated
by the selected roles. Keep the negative scenario for two active listeners and add a positive one
for identical disabled API ports in a worker runtime. Check service (operational) ports regardless
of whether the API role is present.

## 3. Current implementation state

| Area                                                                                             | What needs to be replaced or split                                                                                            |
| ------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------- |
| `packages/service-config/src/{schema,runtime,configLoader}.ts`                                   | The single `services.<service>.runtime`, the notion of a local service, topology validation                                   |
| `services/bootstrap/src/service-registry.ts`                                                     | One full-module loader per service; the queue owner is derived from the name                                                  |
| `services/bootstrap/src/main.ts`                                                                 | Centralized queue list, DBOS name with a runtime suffix, check of all ports, readiness via `BrokerHttpServer`                 |
| `services/bootstrap/src/bootstrap.module.ts`                                                     | Unconditional `ScheduleModule.forRoot()` and shared composition of listeners, DBOS and service modules                        |
| `packages/workflow-runtime/src/module/WorkflowModule.ts`                                         | `DBOS.launch()` without an explicit allowed set of queues; queues registered after launch                                     |
| `packages/workflow-runtime/src/registry/WorkflowRegistry.ts`                                     | Acceptance depends on the workflow instance; the queue is passed as an optional caller option                                 |
| `packages/service-runtime/src/broker/`                                                           | Routing and transport identity rely on the old service ownership; the catalog and acceptance are coupled to executing objects |
| `services/*`                                                                                     | API, workflows and background jobs in shared modules and lifecycle hooks                                                      |
| `infra/federation/http-subscriptions.ts`, `packages/graphql-subscription-transport/src/index.ts` | The callback must keep its link to the gateway replica and the update source                                                  |
| `deploy/k8s/helm/zaytra/templates/runtime.yaml`                                                  | A single bootstrap with `Recreate`, both gateways in the same Pod                                                             |

## 4. Implementation order

### Stage 0. Clarify contracts and build the execution catalog

1. Close R1 and R2 in the canonical specs and related documents. Allocate new BR/SC IDs according to
   `specs/AGENTS.md`; do not change existing IDs when clarifying an existing requirement.
2. For every service in `service-registry.ts`, list API components, workflows, queues, scheduled
   jobs, required connections and dependencies. Record separately the services without workflows or
   schedules: supported roles are defined by the declaration, not by invented groups.
3. Build the graph of synchronous waits on child workflows. For each edge, check the shared limit,
   the partition and the executor budget. Separate orchestration queues from execution-work queues
   where a shared limit blocks progress; also account for cross-service wait cycles.
4. Define the policy for missed scheduler periods, stopping and updating a job version, the concrete
   wait limits and the owner of the recovery mechanism. Add scenarios for recovery after a temporary
   loss of connection to the previous worker and after that worker reappears.

Result: consistent requirements and a complete catalog that make it possible to design the
declarations. Moving a draft to accepted is a separate acceptance of requirements, not a side effect
of writing code.

### Stage 1. Verify the DBOS adapter boundaries

Before changing modules en masse, prepare a minimal integration test bed with an API, two workers
and a shared system database. This is part of the future implementation; the test bed is not run as
part of this review.

- Verify acceptance through the DBOS client without registering executing instances and without
  starting task polling in the API. Align the workflow name, class/config metadata, serialization,
  application identity and execution version with the worker.
- Verify the strict queue list at startup, during dynamic discovery and during recovery. Do not
  treat registering selected queues or using different application names as sufficient isolation.
- Choose the mechanism for detecting executor loss and transferring ownership. Verify that the old
  worker does not commit a competing result after the transfer; idempotency of external effects is
  preserved.
- Verify the independence of the shared limit, the partition limit and the total executor budget.
  Reproduce R1 separately. Do not substitute the total budget with a set of independent partition
  limits.
- Verify drain, emergency shutdown and recovery with a different executor ID.

The local SDK provides client-side enqueue, but whether its metadata matches the current
`ConfiguredInstance` and the recovery guarantees needs verification. The result of this stage is a
justified decision for the adapter and new integration tests. If a required guarantee is not
available, first choose a supported mechanism or clarify the contract; do not hide the limitation by
tuning the replica count.

### Stage 2. Introduce declarations and the role-based topology

Change `packages/service-config` and the bootstrap registry:

- Declarations belong to services, are available without importing modules with side effects and
  contain roles, loaders, the workflow acceptance catalog, workflow → group → queue mappings,
  concurrency limits and activated resources.
- Add `runtimes`, `services` assignments, `roles`, `worker_groups` and the API endpoint. `roles`
  apply to all services of an entry, as defined in the target documentation.
- Derive separate API routes and execution assignments; drop the single universal "service is local"
  flag. Validate references to services, roles, groups, prefixes and the current runtime.
- Validate a single API owner and an owner for each executable group, non-empty worker assignments,
  a single normalized endpoint and conflicts of active resources only.
- Remove deriving the queue owner from its string prefix and the queue list from `main.ts`.
- Move `config.yml`, `config.e2e.yml`, the Helm config and configuration consumers to the new schema
  in one coordinated change. Explicitly reject the old format; do not create a fallback.

Result: a validated topology and a plan for loading roles before the application context is created.

### Stage 3. Separate command acceptance, execution and the broker

Change `packages/workflow-runtime`, `packages/service-runtime/src/broker`:

- Separate the operation catalog and acceptance rules from the executing workflow instances.
- The API performs preliminary authorization, determines the queue from the declaration, stores a
  minimal verifiable tenant/subject context and confirms durable acceptance.
- Remove the caller's ability to choose an arbitrary queue. The partition and other allowed
  parameters are computed or validated by the owner according to the operation contract.
- Implement a single acceptance path for local and HTTP invocations, including child workflows,
  stable identity, a conflict on incompatible payload and a lost acknowledgement.
- `runWorkflow` waits for the status/result and does not execute the body in the API. Status and
  result are available through any ready API replica, with an access check for the relevant service
  and tenant.
- A worker registers only the executing definitions of its assigned groups. Wire in the recovery
  mechanism and the limits chosen in stage 1.
- The router sends actions and acceptance only to the API owner. Inbound dispatch checks the API
  role; outbound authentication checks the service and role assignment independently of API
  ownership.
- Explicitly define Events/App provenance permissions; a regular worker role does not grant them
  automatically. Preserve error types, deadlines and correlation identity.

Result: separated API and worker execute the same command with the existing business contract and
without bypassing the queue. The absence of an available worker does not prevent durable acceptance.

### Stage 4. Split service modules and lifecycle

Start with a vertical slice of Media together with the cross-service dependencies it needs. Then
apply the confirmed scheme to all services from the stage 0 catalog.

- Distribute shared domain dependencies, API adapters, workflow executors and schedules across the
  composition. Pay special attention to Kernel constructors that require the broker, the registry
  and a datasource at the same time.
- Check re-exports and imports: loading the API catalog must not trigger decorators and lifecycle of
  executing classes or background timers.
- Create shared infrastructure once and only for the selected roles. Decouple operational readiness
  from the mandatory dependency on the inbound `BrokerHttpServer`.
- Account for background jobs outside `ScheduleModule`: periodic jobs in Events, Notifications,
  Media and IAM. Move only the initiators of background work; do not turn network deadline timers
  and request lifecycle timers into the scheduler.
- The scheduler starts commands through the API owner with a stable identity of the schedule, scope
  and logical period. Move direct domain work of the scheduler into workflows.
- On shutdown, first stop accepting new work for all active roles, then wait for current work for a
  bounded time, then close connections. A partial startup failure releases resources.

Result: every supported topology is loaded by a single bootstrap artifact; unassigned roles are
enabled neither through DI nor through lifecycle hooks.

### Stage 5. Implement deployment and cross-replica delivery

- Generate a Deployment for each runtime entry; set replicas, resources, probes, the drain limit and
  a unique executor ID. Put the gateways into their own deployment groups.
- Configure Services and network policies: inbound broker and GraphQL are reachable only by API
  replicas; worker/scheduler have separate operational probes.
- Align federation and subgraph addresses with API placement. For callbacks, choose an addressable
  owner of the gateway connection or a cross-replica relay. Handle `check`, heartbeat, `next`,
  `complete` and client reconnection after a replica is lost.
- Check the update source on the service side: callback routing will not fix a local in-memory
  publisher if the change happened on another worker/API. Delivery or reading of shared state that
  matches the contract of the specific subscription is required.
- Configure the update order: already accepted tasks have a compatible executor until completion, or
  a recovery path provided by the contract. This does not introduce support for legacy
  configuration.
- Calculate the total PostgreSQL/DBOS budget, check caches and shared rate limits. Add metrics for
  queue age, active workflows, recovery, incompatible versions and repeated scheduled runs.

Result: scaling replicas up and down does not break routing, limits or recovery.

### Stage 6. Verify acceptance and update the documentation

| Check set                                                              | Scenario mapping                                       |
| ---------------------------------------------------------------------- | ------------------------------------------------------ |
| Invalid roles/groups, duplicate API and worker owners                  | `SC-z0r2`, `SC-z0r5`, `SC-z0r9`, `SC-h2f5`, `SC-n4x8`  |
| Worker calls its own API; a spoofed caller is rejected                 | `SC-z0r6`, `SC-k8m2`, `SC-u3x7`, `SC-z2r1`             |
| API accepts without a worker; co-location also uses the queue          | `SC-z0r3`, `SC-z0r8`, `SC-y8m2`                        |
| Repeated start, lost response, child workflow replay                   | `SC-f9w3`, `SC-d4p5`, `SC-v3k6`, `SC-g7n2`             |
| Foreign queues unavailable at startup, after discovery and on recovery | `SC-z0r4`, `SC-l8v2`, `SC-b8d3`                        |
| Scale-out, executor replacement, incompatible version                  | `SC-z1r2`, `SC-z1r3`, `SC-z1r4`, `SC-z1r5`             |
| Shared limits and partitions with multiple replicas                    | `SC-z1r6`, `SC-z1r7`; new R1 scenario                  |
| Two schedulers create one logical run                                  | `SC-z0r7`                                              |
| Partial startup, shutdown and disabled listeners                       | `SC-q7b5`, `SC-v8n3`, `SC-z1r8`; new R2 scenario       |
| Subscriptions with different receiving and mutating replicas           | `SC-z1r9` and additional reconnection/source scenarios |

This is the minimal matrix of new and changed scenarios; before completion, map all requirements of
the `s2b6` composition to checks, including the inherited authorization and durable workflow
contracts. Add negative tests for cross-tenant result reads and execution with a spoofed context.

Tests are added together with the corresponding changes. Run them via `yarn zaytra` only when the
diff contains new tests, per the project rules; build when a new version of the code is needed. Do
not run `tsc`, `start`, a dev server or a browser for verification. For integration checks, provide
a controlled test harness in advance and do not replace it with manually starting a dev server.

After implementation, update the sections on the current state of bootstrap, DBOS, the broker and
deployment, remove outdated configuration examples and describe the actual limitations. Make changes
to the public documentation in accordance with its own `AGENTS.md`.

## 5. Dependencies and completion criterion

Order: stage 0 → DBOS verification in stage 1 → topology and declarations → broker/DBOS and service
composition → deployment and subscriptions → full acceptance. Changes to infrastructure packages,
consumers and configuration must form consistent working slices; a transitional old format is not
added for the sake of splitting the work.

The work is complete when a single artifact supports the monolith and separated roles of all
declared services; multiple API, worker and scheduler replicas pass the acceptance matrix; the queue
does not lose accepted commands on executor loss and during updates; limits, tenant isolation and
subscriptions are preserved. Splitting only Media or adding the `roles` field without the other
stages does not meet these criteria.

## 6. Checks performed in this review

A static review of the diff, the new files, the related contracts and the listed code areas was
performed; the local source code of the installed SDK was examined to assess queues. Tests, build,
`tsc`, a dev server and a browser were not run. This review does not confirm execution results or
the readiness of the multi-replica system.
