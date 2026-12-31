---
tags:
  - admin
  - graphql
  - aggregate
  - mutation
  - dbos
  - workflow
  - batch
  - transaction
  - events
  - audit
related:
  - specs/docs/patterns/no-cas
  - specs/docs/patterns/admin-graphql-layer
  - specs/docs/packages/workflow-runtime/idempotency
  - specs/docs/packages/workflow-runtime/workflows
  - specs/docs/packages/workflow-runtime/transactional-steps
  - specs/docs/architecture/transactional-outbox
---

# Admin aggregate mutations

## Decision

All changes to an existing aggregate root through the Admin GraphQL API, except deleting the
aggregate root itself, must go through a single unified mutation:

```graphql
<aggregate>Update(
  <aggregate>Id: ID!
  operations: <Aggregate>UpdateInput!
): <Aggregate>UpdatePayload!
```

`operations` describes all allowed changes to the aggregate root itself and to the entities it owns.
Separate admin mutations for changing fields, status, order, links, or CRUD of child entities are
not allowed.

Deleting the aggregate root itself is not an update operation. It is always expressed as a separate
`<aggregate>Delete` mutation, which starts a separate durable `<Aggregate>DeleteWorkflow` and, after
a successful transactional commit, publishes `<aggregate>Deleted`. This rule applies to both soft
delete and physical delete of the root. Deleting owned entities inside an aggregate that is kept
remains part of the `<aggregate>Update` operations.

The reference implementation of the pattern is `documentUpdate` and `DocumentUpdateWorkflow`: the
resolver converts the GraphQL input into ordered internal operations and starts one durable
workflow; the workflow applies the operations in separate durable steps, collects
`operationResults`, and after successful changes publishes `documentUpdated`.

## Scope

The rule is mandatory for all Admin API bounded contexts and all records owned by an aggregate:

- patching aggregate root fields;
- lifecycle/status changes and publish/unpublish, except deleting the aggregate root;
- adding, changing, deleting, and reordering owned entities;
- changing assignments/links of entities owned by the aggregate;
- batch changes to several parts of an aggregate in a single request.

After an aggregate is created, any of its write paths, except deleting the aggregate root itself,
must be expressed as an operation in `<aggregate>Update`. You must not add, for example,
`versionUpdate`, `folderMove`, `documentPublish`, or `<child>Create` as a separate public write path
if the action belongs to the aggregate and can be represented by its update operation.

`<aggregate>Create` is allowed only as a bootstrap command, because the aggregate root does not
exist yet. It must also start a registered durable workflow; after a successful transactional
commit, the workflow publishes `<aggregate>Created`. `<aggregate>Delete` is the second mandatory
lifecycle command and is not modeled as a field or operation inside `<aggregate>Update`. Any other
separate mutation name is allowed only for a standalone semantic command that is not a change to a
single existing aggregate. Such an exception must be explicitly justified in the bounded context's
architecture document. UI convenience or a historically existing CRUD endpoint is not a
justification.

## File structure and domain terminology

Each concrete workflow is placed in its own folder. The folder is an isolated implementation unit of
the command and contains the workflow itself, all scripts used only by it, and a separate `dto`
folder with all contracts of the workflow and its scripts.

Typical structure:

```text
workflows/
  document-update/
    DocumentUpdateWorkflow.ts
    scripts/
      DocumentUpdateFieldsScript.ts
      DocumentVersionCreateScript.ts
    dto/
      DocumentUpdateInput.ts
      DocumentUpdateOperation.ts
      DocumentUpdateResult.ts
      DocumentUpdateStepResult.ts
```

File names and additional grouping levels may follow the conventions of the specific service, but
the ownership boundary remains mandatory:

- a workflow file is not placed in a shared flat folder together with other workflows;
- all scripts called by this workflow are located inside this workflow's folder;
- a script belongs to exactly one workflow and is not imported by another workflow;
- reusing a script across workflows is not allowed; shared business logic must be extracted into an
  explicitly named stateless domain service, policy, calculator, or another suitable component, and
  each workflow calls it through its own script;
- the `dto` folder contains all immutable input, operation, plan, step result, workflow result, and
  other contracts exchanged by the workflow and its scripts;
- the DTOs and internal contracts of one workflow are not used as an implicit public contract of
  another workflow; a truly shared technical contract must live in the corresponding shared package
  and must not contain the business-specific model of a particular command.

In a concrete business domain, using `aggregate` as the name of a business entity or as part of the
name of a business contract is not allowed. Code, DTOs, operations, scripts, the GraphQL contract,
error paths, and events use the real names of domain entities: for example,
`DocumentUpdateWorkflow`, `documentId`, `DocumentUpdateInput`, not `AggregateWorkflow`,
`aggregateId`, or `AggregateDto`.

The term `aggregate` is acceptable only in generic architecture documentation and generic
infrastructure/service-runtime abstractions, such as `AggregateUpdateWorkflow`, where it denotes the
architectural pattern rather than an entity of a specific bounded context. When implementing in a
service, generic parameters and hooks must be expressed through the names of the corresponding
domain entities and commands.

## Multi-aggregate batch mutations

The reference multi-aggregate batch mutation is `documentBulkUpdate` and the durable
`DocumentBulkEditWorkflow`. A batch is a separate asynchronous job command: the mutation validates
and normalizes the request, starts a durable coordinator, and returns a job, while progress and
results of individual operations are read through job items. A batch does not return a synchronous
array of aggregate payloads and does not hold the GraphQL request until all child updates finish.

A batch endpoint does not create a new domain write path. For each aggregate it uses the same
GraphQL-to-domain mapper, the same ordered list of internal operations, and the same registered
`<aggregate>Update` workflow as the single mutation. Batch-specific handlers may manage only the
job/item lifecycle, cancellation, supersession, and progress; duplicating domain operations in
separate scripts or repositories is not allowed.

Typical public contract:

```graphql
input ExampleBulkUpdateInput {
  examples: [ExampleBulkUpdateItem!]!
}

input ExampleBulkUpdateItem {
  exampleId: ID!
  operations: ExampleUpdateInput!
}

type ExampleBulkUpdatePayload {
  job: ExampleBulkUpdateJob
  userErrors: [BulkUpdateUserError!]!
}

type ExampleBulkUpdateJob implements Node {
  id: ID!
  status: BulkUpdateJobStatus!
  createdAt: DateTime!
  startedAt: DateTime
  finishedAt: DateTime
  progress: BulkUpdateJobProgress!
  items(first: Int, after: String, statusFilter: [BulkUpdateItemStatus!]): BulkUpdateItemConnection!
}

type BulkUpdateItem implements Node {
  id: ID!
  aggregateId: ID!
  operationType: String!
  operationIndex: Int!
  status: BulkUpdateItemStatus!
  errors: [BulkUpdateUserError!]!
  cancelReason: BulkUpdateCancelReason
}
```

The job lifecycle contains at least `QUEUED`, `RUNNING`, `COMPLETED`, and `CANCELLED`. The item
lifecycle contains `PENDING`, `RUNNING`, `SUCCEEDED`, `FAILED`, `CANCELLED`, and `SUPERSEDED`.
Progress is built from durable item states, not from the coordinator workflow's in-memory counters.
The GraphQL payload contains only the errors that prevented the job from being created;
business/execution errors after the durable start are stored in the corresponding job items.

### Request mapping and job creation

1. Batch input is required and cannot be empty. The bounded context sets an explicit maximum of
   aggregate items and total public operations; for document bulk update, no more than 100 documents
   and 500 operations.
2. The aggregate ID of each item is passed separately from the required `operations`. An empty
   `operations`, empty operation arrays, and an item without a valid operation are rejected before
   the durable start.
3. The resolver decodes all global IDs and applies the canonical single-update mapper to all items.
   It keeps the original item/operation positions in metadata and returns the full list of
   syntactic/request-level errors before the workflow starts. The resolver does not write job, item,
   or aggregate rows directly.
4. Tenant ownership and aggregate-wide prevalidation that requires database reads are performed by a
   durable coordinator step before executable items are created or the first child update is
   started. A failure of the shared prevalidation allows no aggregate writes.
5. Repeated aggregate IDs are deterministically grouped into one aggregate operation stream. The
   order is defined by the pair `(inputItemPosition, operationPosition)`; sorting by the local
   operation index alone is not allowed. The grouping policy and the mapping of original positions
   are documented in the public contract.

The coordinator is started as a registered durable workflow through the broker with a `time-window`
idempotency context: the tenant organization, a stable semantic operation name, the
transport-assigned `requestTimestamp`, `windowMs: 5_000`, and the normalized ordered batch content.
`requestId`, actor, timestamp, and other volatile transport values are not part of the content. A
repeated semantic request within the window gets the same job and does not create a second set of
job items.

The job ID, item IDs, fence tokens, and other nondeterministic values are created inside a durable
transactional step. Creating the job, all its items, and the aggregate fences is committed
atomically together with the DBOS checkpoint. The coordinator does not access the repository
directly: job lifecycle mutations are performed through local scripts inside `@TransactionalStep()`.

### Group execution, fencing, and supersession

After the durable job creation, the coordinator groups items by aggregate ID. For each aggregate
there is one fence token of the current job. A new job touching the same aggregate atomically
replaces the fence and moves the not-yet-applied items of the previous job to `SUPERSEDED`. The old
coordinator must check the durable item/fence state before the child start and cannot apply a
superseded operation.

The operations of one aggregate are passed as one ordered list to the canonical `<aggregate>Update`
child workflow. The child invocation uses `source: "workflow"`, the parent `DBOS.workflowID`, stable
`stepId`/`callId`, and the same partitioned queue with the key `projectId:aggregateType:aggregateId`
as the single update. A batch-wide queue key, a random child workflow ID, a child-entity key, and
bypassing the canonical queue are not allowed.

After child completion, the coordinator matches each `operationResult` with a job item by the stored
public position, not by the implicit order of database rows or the response length. Success moves
the item to `SUCCEEDED`, a business failure moves it to `FAILED` with the stored errors. A missing,
extra, or duplicated child result is a workflow invariant error and is not masked by a successful
status.

Atomicity exists within each public operation or dependent operation group of one aggregate.
Different aggregate groups commit independently; a failure of one aggregate does not roll back
already completed groups. The `COMPLETED` job status means that all items have reached a terminal
state, not that all operations were applied successfully. Cancellation stops only items that have
not started yet and does not roll back committed changes.

Each canonical child workflow publishes `<aggregate>Updated` on its own after its commit and builds
the audit only from the operations of this aggregate that were actually applied. The bulk
coordinator does not publish a substitute aggregate lifecycle event and does not duplicate child
events. A separate job completion event is acceptable only as a lifecycle event of the job itself
and does not replace aggregate events/audit.

## GraphQL contract

GraphQL does not support input unions, so public operations are modeled as fields of
`<Aggregate>UpdateInput`. Repeatable actions use arrays of action-based inputs.

```graphql
input ExampleUpdateInput {
  fields: ExampleFieldsInput
  status: ExampleStatus
  children: [ExampleChildOperationInput!]
  links: [ExampleLinkOperationInput!]
}

input ExampleChildOperationInput {
  action: ExampleChildOperationAction!
  childId: ID
  values: ExampleChildValuesInput
}

enum ExampleChildOperationAction {
  CREATE
  UPDATE
  DELETE
  MOVE
}

type ExampleUpdatePayload {
  example: Example
  operationResults: [OperationResult!]!
  userErrors: [GenericUserError!]!
}
```

Deleting the aggregate root has a separate contract and does not use `ExampleUpdateInput`:

```graphql
type Mutation {
  exampleDelete(exampleId: ID!): ExampleDeletePayload!
}

type ExampleDeletePayload {
  deletedExampleId: ID
  userErrors: [GenericUserError!]!
}
```

A delete input may contain only the parameters of the delete command itself. Update operations or
CRUD of owned entities must not be moved into it.

The contract must follow these rules:

1. The aggregate root identifier is passed separately from `operations`.
2. `operations` is required (`!`) and cannot be empty. A GraphQL input object with zero operation
   fields set, as well as empty operation arrays if they do not represent a valid operation, are
   rejected as a request-level validation error before the workflow starts.
3. The order of elements in arrays is part of the contract and is preserved by the resolver and the
   workflow.
4. `OperationResult` contains a stable `type`, `applied`, `entityId` if needed, and `errors` with a
   path to the original `operations` field.
5. `userErrors` contains the aggregated list of errors from `operationResults` and request-level
   errors.
6. `expectedRevision`, `expectedVersion`, ETag, or any other CAS token must not be added to the
   public Admin GraphQL input and payload. The end-to-end CAS ban is defined below.

For `organizationUpdate`, map `fields`, `ownership`, `members[]` and `roles[]` in that order. Each
role position uses a single matching branch and the root organization identity. Return its
zero-based `position`, errors and committed identity. Authorize the complete sequence before
effects, then repeat against locked facts. A position cannot gain a permission from a preceding one.
Commit all local changes, invalidation and durable results together. A lost response must not
duplicate a grant, role or event. For independent commands and their permissions see
[[specs/docs/adrs/admin-graphql]].

One public operation may call several internal scripts. The split into scripts is an implementation
detail and by itself does not create additional `operationResults` elements.

## Resolver boundary

An Admin resolver does not perform domain writes and does not publish events. Its responsibilities
are limited to:

1. decoding global IDs and syntactically validating the request;
2. converting the GraphQL input into a typed ordered list of internal operations;
3. storing the GraphQL field path in the metadata of each operation;
4. creating the tenant/project/user context;
5. starting `<service>.<aggregate>Update` or `<service>.<aggregate>Delete` via
   `broker.runWorkflow()`;
6. converting the workflow result back into the GraphQL payload.

The root workflow of every Admin aggregate mutation (`<aggregate>Create`, `<aggregate>Update`, and
`<aggregate>Delete`) must be started with a `time-window` idempotency context. The same semantic
request delivered again within the window must not start a second set of changes.

### Update queue and ordering

Each `<aggregate>Update` root workflow is started through a partitioned DBOS queue. The partition
key must uniquely identify the aggregate instance: at least `projectId`, a stable aggregate type,
and the decoded aggregate ID. For example: `${projectId}:document:${documentId}`. The same key
guarantees sequential execution of update workflows for one aggregate; different aggregates may run
in parallel within the queue's overall concurrency.

The queue is registered with `globalConcurrency: 32`, `workerConcurrency: 32`,
`partitionConcurrency: 1`, and `partitionWorkerConcurrency: 1`. The global limits set the queue's
throughput, and the partition limits ensure ordering for one aggregate. A project-wide key, a random
key, or a child entity key must not be used: they respectively create unnecessary serialization or
allow concurrent writes to one aggregate.

Time-window idempotency is resolved by the registry before enqueueing. A repeated semantic request
within the window joins an already existing queued/running workflow or gets its stored result and
**does not create a new queue entry**. Therefore, `workflowId`, `deduplicationID`, a local
deduplication check, or a separate mutex must not be added for the root update: the identity is
derived entirely from the `time-window` context.

```ts
const result = await broker.runWorkflow(
  "documents.documentUpdate",
  workflowInput,
  {
    source: "time-window",
    organizationId: ctx.project.organizationId,
    resourceId: documentId,
    operation: "documentUpdate",
    content: workflowInput.operations,
    requestTimestamp: ctx.requestTimestamp,
    windowMs: 5_000,
  },
  {
    adminContext: ctx.adminContext,
    queueName: "aggregate_mutations",
    enqueueOptions: {
      queuePartitionKey: `${ctx.project.id}:document:${documentId}`,
    },
  },
);
```

`aggregate_mutations` is the single shared queue for root update/delete workflows of all services.
It is registered by bootstrap; services only assign workflows of the `mutations` group to it. The
registry prepends the service to the passed local key: the resulting key is the JSON array
`[service, localAggregateKey]`. Update/delete of one aggregate pass the same local key. Reference
implementation of the partition key and queue start:
`services/iam/src/workflows/iamAggregateMutationQueue.ts` and
`services/iam/src/resolvers/admin/RoleMutationResolver.ts`.

Calling a write script/repository directly from a resolver is not allowed. Publishing
`<aggregate>Updated`, `<aggregate>Created`, or `<aggregate>Deleted` from a resolver is also not
allowed: there would be a non-durable gap between commit and emit that cannot be reliably recovered
after a process crash.

### Time-window idempotency

An Admin aggregate mutation resolver must use the new DBOS context:

```ts
await broker.runWorkflow(
  "example.exampleUpdate",
  workflowInput,
  {
    source: "time-window",
    organizationId: ctx.project.organizationId,
    resourceId: aggregateId,
    operation: "exampleUpdate",
    content: workflowInput.operations,
    requestTimestamp: ctx.requestTimestamp,
    windowMs: 5_000,
  },
  { adminContext: ctx.adminContext },
);
```

The contract is mandatory for `<aggregate>Create`, `<aggregate>Update`, and `<aggregate>Delete`:

- `requestTimestamp` is assigned once at the gateway/Fastify boundary and is taken from the
  request-scoped `ServiceContext`; the resolver and workflow do not call `Date.now()` for
  idempotency;
- `windowMs` for Admin aggregate mutations is `5_000`;
- Tenant commands use the verified `organizationId` and optional `projectId`. Account commands use
  the deployment and subject, with no tenant IDs. The broker binds the service and the registry
  scopes keys to the admitted actor. A profile update uses `<instanceId>:user:<subject>` as its
  local queue key. Organization creation uses the normalized slug as its resource until IAM assigns
  an organization ID.
- `resourceId` for update/delete equals the decoded aggregate root ID; for create, the command's
  deterministic business identity is used, and if the root ID is created inside the workflow, the
  project ID together with a unique operation name;
- `operation` is the command's stable qualified semantic name without a timestamp or request ID;
- `content` contains only the command's normalized semantic input: mapped operations for update, the
  create input for create, and the delete command parameters for delete;
- `requestId`, `requestTimestamp`, actor/user metadata, tracing headers, and other volatile
  transport values must not be included in `content` or `contentHash`;
- for actor-scoped commands such as `organizationUpdate`, the verified `actorId` is a separate
  identity component. Keep the normalized operations in input order. Changing the selected project
  does not change an organization update's identity.
- an equivalent request less than five seconds after first acceptance joins the live workflow or
  reuses its command identity. A repeated request does not extend the window.
- at or after expiry a fresh request receives a new identity and undergoes current checks.
  Redelivery of an existing command retains its identity even after expiry.
- an invalid timestamp/window/content fails with `INVALID_TIME_WINDOW_IDEMPOTENCY_CONTEXT` rather
  than falling back to a random workflow ID.

Resolution of adjacent time buckets and the durable start are serialized inside `WorkflowRegistry`
by a single PostgreSQL advisory lock on the semantic identity. The resolver does not implement its
own lookup, mutex, cache debounce, or timestamp rounding. The registry must retain the selected
identity and time of first acceptance for the window independently of DBOS history (BR-tw01). The
domain must independently retain any outcome needed on redelivery (BR-b529). Re-entering a workflow
after history cleanup recovers that outcome before repeating any effect. A wait on a missing
execution ID still fails with `WORKFLOW_RESULT_UNAVAILABLE` (BR-r9w4).

`source: "content"`, content with a nested `requestId`, a resolver-generated UUID, and an explicit
`options.workflowId` are not allowed for the root workflow of an Admin aggregate mutation. This rule
does not change the idempotency of child workflows: child workflow/event publication still uses
`source: "workflow"` with the parent `DBOS.workflowID` and stable `stepId` and `callId`.

## Durable workflow

Each `<aggregate>Update` is implemented as a registered DBOS `@Workflow` and is started through the
service broker. The update workflow is the only orchestration write path for changes to an aggregate
that is kept. The separate lifecycle mutations `<aggregate>Create` and `<aggregate>Delete` follow
the same rules of durable execution and transactional steps and publish `<aggregate>Created` and
`<aggregate>Deleted` respectively.

Typical execution order:

```text
Admin resolver
  -> map and validate input
  -> <service>.<aggregate>Update durable workflow
       -> durable pre-validation
       -> transactional operation step 1
       -> transactional operation step 2
       -> ...
       -> durable <aggregate>Updated publication
  -> aggregate + operationResults + userErrors
```

Deletion has an independent durable path:

```text
Admin resolver
  -> decode and validate delete command
  -> <service>.<aggregate>Delete durable workflow
       -> durable pre-validation
       -> transactional aggregate delete step
       -> durable <aggregate>Deleted publication
  -> deleted aggregate ID + userErrors
```

`<Aggregate>DeleteWorkflow` does not extend `AggregateUpdateWorkflow` and does not replace delete
with a call to the update workflow. The delete workflow must meet the same requirements for replay
safety, tenant scope, transactional boundaries, idempotency, and durable event publication.

The workflow body must be replay-safe. Generating IDs, time, random values, and any other
nondeterministic actions are performed inside a durable step so that replay gets the stored result.

### Base AggregateUpdateWorkflow contract

All new Admin update workflows with an operations array must extend `AggregateUpdateWorkflow` from
`@zaytra/service-runtime`:

```ts
import {
  AggregateUpdateWorkflow,
  type AggregateOperationPlanItem,
  type AggregateOperationRef,
  type AggregatePrevalidation,
} from "@zaytra/service-runtime";

class ExampleUpdateWorkflow extends AggregateUpdateWorkflow<
  ExampleUpdateInput,
  ExampleOperation,
  OperationResult,
  ExampleChanges,
  ExampleUpdateResult
> {
  @Workflow("exampleUpdate")
  async run(input: ExampleUpdateInput): Promise<ExampleUpdateResult> {
    return this.executeAggregateUpdate(input);
  }

  // Implementations of the domain-specific hooks are shown below.
}
```

The base class does not replace `@Workflow`, `@Policy`, or the service-local `@TransactionalStep()`:
they stay on the concrete workflow. It fixes the common lifecycle:

```text
prevalidateAggregate
  -> planOperations
  -> applyPlanItem for each plan item in input order
  -> merge checkpointed changes
  -> successResult (event only on actual changes)
```

A concrete workflow must implement the following hooks:

| Hook                                                   | Purpose and constraints                                                                                                                                                                                                            |
| ------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `operations(input)`                                    | Returns an immutable ordered list of internal operations. An element's position in this list is its public identity.                                                                                                               |
| `prevalidateAggregate(input)`                          | Performs durable prevalidation via `@WorkflowStep()` and `kernel.runScript()`: tenant/ownership, aggregate-wide invariants, mutual dependencies between operations. Before the first write.                                        |
| `planOperations(refs)`                                 | Returns the execution plan. Each input index must be present exactly once and in the original order. A batch is allowed only as a group of **contiguous** positions.                                                               |
| `applyPlanItem(input, item)`                           | Runs only local `@TransactionalStep()` methods and returns a `Map<position, DurableStepResult>`. The map must contain one result for each position of the group; a result must not be matched by the order of the script response. |
| `mergeChanges` / `initialChanges` / `hasActualChanges` | Reconstruct event change hints exclusively from checkpointed step results. `null` changes mean a no-op.                                                                                                                            |
| `prevalidationFailure`                                 | Builds ordered failure results without writes.                                                                                                                                                                                     |
| `successResult`                                        | Builds the payload and, after all commits, starts a child workflow/saga for the event or external delivery.                                                                                                                        |

`AggregateUpdateWorkflow` checks the plan and the results with runtime invariants: all positions
must be covered exactly once, batch positions must be contiguous, and the handler must return an
outcome for every position. Therefore `results.push(...)`, index-based matching of batch responses,
and deferred execution of an operation outside its plan group are not allowed.

#### Partial apply and atomicity

The `organizationUpdate` contract defines one dependent group. Its profile, ownership and member
positions share one transaction and one write checkpoint. A committed profile step alone cannot
represent the outcome of that group.

Partial apply is acceptable only between independent public operations. Each operation or explicitly
declared dependent batch group must have a single transactional apply boundary. Inside apply:

- business validation is performed before the first write (preferably in `prevalidateAggregate`);
- a successful result is returned only after all related local writes;
- if an error is detected after the first write, it is not turned into `applied: false`: the
  exception leaves `@TransactionalStep()` so that DBOS rolls back the transaction and the
  checkpoint;
- the handler does not call the broker, HTTP, storage, or another service.

If a swap or another algorithm requires reordering database writes, it is modeled as a contiguous
batch group. The internal SQL order may differ from the input only inside this group, but
`OperationResult` and errors are always returned by the original `position`.

### Workflow quality criteria

- the workflow has a single broker-registered `@Workflow` entry point; a root Admin aggregate
  mutation starts it only with `source: "time-window"`, tenant scope, the transport-assigned
  `requestTimestamp`, `windowMs: 5_000`, and semantic content without volatile metadata;
- `<aggregate>Update` is started in a partitioned queue with a key that uniquely identifies the
  aggregate instance (`projectId:aggregateType:aggregateId`); the same key runs sequentially, and a
  time-window duplicate does not create a second queue entry;
- the body is replay-safe: the order, branching, and arguments of steps depend only on the input and
  stored step results; IDs, time, random, and other nondeterministic values are created only in a
  durable step;
- all significant stages have a separate durable step boundary, and database writes are performed
  only in `@TransactionalStep()`;
- the workflow does not access the `repository` directly, including in pre-validation and read-only
  steps: each local database step calls a script via `kernel.runScript(..., workflowContext)`; this
  restores the `ServiceContext` and tenant scope during DBOS replay;
- a transactional step atomically commits local domain writes and the DBOS checkpoint, contains only
  local database work, and lets exceptions propagate;
- direct broker calls, S3, HTTP, email, and other external side effects are performed in separate
  `@SideEffectStep()` steps only after the local commit; this is a real durable DBOS step with
  retry/timeout, and each call has a stable idempotency context if the target supports it;
- `broker.runWorkflow()` and `broker.runSaga()` must not be called from `@WorkflowStep()`,
  `@SideEffectStep()`, or `@TransactionalStep()`; the method that starts a child workflow/saga is
  marked with the metadata-only `@ChildWorkflowStep()` decorator and is called directly from the
  workflow body after the required step completes, with stable `parentWorkflowId`, `stepId`, and
  `callId`;
- the retry policy applies only to transient errors and is bounded by backoff/attempts; business,
  validation, and timeout errors are not retried as transient; critical delivery errors must not be
  logged and swallowed;
- the concrete workflow is responsible only for orchestration: planning operations, calling durable
  steps, collecting checkpointed change hints, and starting post-commit delivery. Complex domain
  validation, calculations, and transformations are moved to typed scripts/services; the workflow
  does not become a service locator or a monolithic handler of all aggregate rules;
- workflow dependencies (kernel, repository datasource, scripts/services) are passed explicitly via
  DI. `getInstance()`, a mutable global singleton, and hidden retrieval of a runtime dependency
  inside the workflow are not allowed;
- dispatch of internal operations must be exhaustive (`switch` over a discriminated union with
  `assertNever`). The operation type must not be determined via `startsWith` or string matching, and
  an unknown type must not be sent to another operation's default handler;
- the read boundary is type-safe: the query type uniquely determines the result type. Casting
  `unknown` to an arbitrary generic `T` at the `runScript` boundary is not allowed; a discriminated
  query/result map or separate typed read scripts are used for this;
- the workflow input, execution plan, and checkpointed results are immutable (`readonly`). The
  workflow and scripts do not mutate caller-owned arrays, objects, or accumulators; change hints are
  always returned from the durable step result;
- prevalidation and apply do not create N+1 database calls: IDs are collected and read with batch
  queries where possible; cardinality/combination calculations check for overflow and the
  safe-integer range;
- auth/tenant scope, ownership, and aggregate-wide invariants are checked before the first write
  step;
- the contract explicitly defines atomicity: partial apply is acceptable only for independent
  operations; distributed changes that require cancellation are implemented as a durable saga with
  compensation;
- `operationResults` and errors are stable: they preserve the input order, a machine-readable code,
  and the original GraphQL field path;
- the event is started as a durable child workflow directly from the workflow body only after the
  actual commit, includes the tenant, actor, and subject, and is not sent for a no-op or a fully
  unsuccessful request; an aggregate lifecycle event contains a mandatory sanitised `payload.audit`
  built from checkpointed step results;
- there are no CAS/optimistic-lock preconditions in the workflow and its write path;
- the workflow ID, step ID, aggregate ID, and tenant are available in logs/traces; code changes must
  not change the meaning of already stored steps when replaying existing executions.

## End-to-end CAS ban

Compare-and-swap (CAS) and optimistic locking are completely forbidden on the write path, regardless
of which layer the check is hidden in.

The general project-wide rule is defined in [[specs/docs/patterns/no-cas]] and is mandatory for all
services.

The ban is mandatory for all layers:

- schema/migrations do not add `version`, `revision`, `lock_version`, timestamp, or hash columns
  intended for CAS;
- SQL and Drizzle updates/deletes do not add an expected version/revision/timestamp/hash to `WHERE`
  and do not perform a preliminary read-compare-write check;
- repositories, mutation builders, and scripts do not accept a CAS token, do not create stale-object
  conflicts, and do not turn the affected-row count into optimistic-lock semantics;
- workflows and broker contracts do not pass an expected state token between steps or services;
- the GraphQL schema, resolvers, REST/internal API, events, and clients do not expose a CAS
  precondition, including `expectedVersion`, `expectedRevision`, `If-Match`, and ETag for writes;
- the UI does not store or send a version/revision as a condition for applying changes and does not
  offer a retry flow based on refreshing a CAS token.

Technical sequence/revision/version identifiers are acceptable only as immutable provenance, event
order, format version, or idempotency metadata. They cannot be accepted from the caller or compared
with the current mutable state as a precondition for a write. Checking the tenant scope, identity,
and expected cardinality of affected rows remains mandatory, but a mismatch is a not-found, scope,
or integrity error, not a CAS conflict.

## Transactional steps

Each operation that writes to the service's PostgreSQL is performed in a separate
`@TransactionalStep()`. The step atomically commits domain writes and the DBOS completion checkpoint
in `dbos.transaction_completion`.

```ts
@TransactionalStep({
  txManager: (self: ExampleUpdateWorkflow) => self.kernel.repository.txManager,
  dataSource: (self: ExampleUpdateWorkflow) =>
    self.kernel.repository.dbosDataSource,
})
private async stepUpdateFields(
  params: ExampleUpdateParams,
  context: RunScriptContext,
): Promise<OperationResult> {
  return this.kernel.runScript(ExampleUpdateScript, params, context);
}
```

Mandatory properties of a transactional step:

- it contains only the current service's database work;
- all writes required for the invariants of one operation are performed in one transaction;
- nested scripts/repositories reuse the current DBOS transaction;
- an exception must leave the step; an infrastructure failure must not be turned into a successful
  checkpoint with a failure value;
- broker calls, child workflows, other services, S3, email, webhooks, and any external side effects
  are not allowed inside `@TransactionalStep()`;
- a DB write must not be placed in a regular `@WorkflowStep()`;
- `@TransactionalStep()` must not be wrapped in `DBOS.runStep()`.

If one public operation contains several closely related database writes, they remain one
transactional step. If the operations are independent and the contract allows partial apply, each
gets a separate transactional step and a separate `OperationResult`. Atomicity semantics must be
defined before implementation, rather than depending accidentally on the number of scripts.

A distributed operation that requires compensating already completed external actions is modeled as
a durable saga. This does not lift the rule: local database writes are still performed only in a
`@TransactionalStep()` called from the saga body, and external calls in separate durable saga steps.

### Exception: read requests before the local commit

The rule "external calls only after the local commit" applies to calls that change something in an
external system. A read request to another service (a lookup) is allowed before the first local
write step if the operation cannot be validated or its plan cannot be built without the response:
for example, the plan for changing organization members requests the current roles from IAM in order
to reject the edit before the operation is committed. Such a lookup:

- runs in a separate `@SideEffectStep()` with bounded retry, and its response is stored in the
  checkpoint and passed to subsequent steps as input, without a repeat request on replay;
- changes nothing in the target service and requires no compensation;
- does not replace a check under a lock: anything that may become stale between the lookup and the
  write is re-checked in the transactional step or fixed by the plan itself, which is applied
  without replanning;
- is not used as a CAS precondition: the lookup result is not compared with the current state as an
  expected version.

Mutating external calls are still performed only after the local commit of the operation's write.

## Errors and partial apply

Before the first write step, the workflow must perform all checks needed to prevent a predictably
invalid batch: ownership, references between owned entities, and aggregate-wide invariants.

A business/validation error of a specific operation is returned in its `OperationResult.errors`.
Previously committed independent operations are not rolled back automatically. If the contract
allows continuation, the workflow executes the following operations and returns the full ordered
result. If an invariant requires all-or-nothing, the related changes must be combined into one
operation and one transactional step, or implemented as a saga with explicitly defined compensation.

An infrastructure exception is not masked as `userErrors`: it must let DBOS retry or recover the
workflow according to the retry policy.

An error that escapes a durable step is not checked via `instanceof KernelError` and is not cast to
`KernelError` via `as`: on replay, the original prototype is not guaranteed. A concrete workflow
must call `toOperationError()` outside the step and build `OperationResult.errors` only from a
serializable `OperationError`. Catching an error inside `@TransactionalStep()` to return
`applied: false` is not allowed, because a successful return commits the transaction instead of
rolling it back.

Service-specific error wrappers, factories like `<service>Error(...)`, string markers, and JSON
envelopes for durable workflow errors are not allowed. Application scripts and services use the
shared `KernelError`; durable orchestration uses the shared `OperationError`.

## Publishing the aggregate event

After an actual change to the aggregate, the update workflow must publish the domain event
`<aggregate>Updated`; the create workflow publishes `<aggregate>Created` after creation, and the
delete workflow publishes `<aggregate>Deleted` after deletion. Publication is performed after all
corresponding database transactions have completed and separately from them.

The preferred path matches `DocumentUpdateWorkflow`:

```ts
@ChildWorkflowStep()
private async emitExampleUpdated(input: Input, changes: Changes): Promise<void> {
  await this.broker.runWorkflow(
    "events.emit",
    {
      eventType: "exampleUpdated",
      payload: {
        exampleId: input.exampleId,
        projectId: input.context.projectId,
        reasons: getExampleUpdatedReasons(changes),
      },
      context: {
        organizationId: input.context.organizationId,
        userId: input.context.userId,
      },
      subject: { type: "example", id: input.exampleId },
      actor: input.context.userId
        ? { type: "user", id: input.context.userId }
        : undefined,
      emitKey: `example:${input.exampleId}`,
    },
    {
      source: "workflow",
      workflowId: DBOS.workflowID!,
      stepId: "emitExampleUpdated",
      callId: input.exampleId,
    },
  );
}
```

Event requirements:

- the emit method is marked with `@ChildWorkflowStep()`, which stores only semantic metadata and
  does not create a DBOS step; the method is called directly from the parent workflow body after the
  corresponding transactional steps complete;
- the idempotency context is derived from the parent `DBOS.workflowID`, a stable `stepId`, and
  `callId`;
- the event contains the tenant/project context, aggregate ID, actor, and subject;
- the payload contains only the change hints/reasons or partial deltas required by the contract;
- the event is published if at least one operation actually changed the state;
- with partial apply, the event describes only the successfully applied changes;
- a no-op, a pre-validation failure, and a fully unsuccessful request do not publish an event;
- a publication failure must not be lost: durable execution must resume delivery after the process
  recovers;
- custom outbox tables and polling publishers are not allowed.

### Audit contract of an aggregate mutation event

The synchronous `audit.recordPlatformAction` command is reserved for privileged disclosures and
pre-workflow denials outside aggregate mutations. A mutation must always use the private fact path.

Every `<aggregate>Created`, `<aggregate>Updated`, and `<aggregate>Deleted` event published by an
Admin aggregate mutation workflow must contain a standardized `payload.audit`. A separate audit-only
event and a direct `audit.*` call from a mutation workflow are not allowed: the audit service builds
an append-only projection as a durable subscriber of the existing aggregate lifecycle events.

Minimal contract:

```ts
interface AggregateMutationAudit {
  readonly kind: "aggregate-mutation";
  readonly schemaVersion: 1;
  readonly projectId: string;
  readonly action: "CREATE" | "UPDATE" | "DELETE";
  readonly command: string;
  readonly aggregate: {
    readonly type: string;
    readonly id: string;
  };
  readonly operations: readonly AggregateMutationAuditOperation[];
}

interface AggregateMutationAuditOperation {
  readonly position: number;
  readonly type: string;
  readonly action: "CREATE" | "UPDATE" | "DELETE" | "MOVE" | "LINK" | "UNLINK";
  readonly target?: {
    readonly type: string;
    readonly id: string;
  };
  readonly changes: readonly AggregateMutationAuditChange[];
}

interface AggregateMutationAuditChange {
  readonly path: string;
  readonly kind: "SET" | "ADD" | "REMOVE" | "MOVE";
  readonly before?: SanitizedAuditValue;
  readonly after?: SanitizedAuditValue;
}
```

The audit envelope is built according to the following rules:

- the update workflow collects audit operations exclusively from the checkpointed results of
  `@TransactionalStep()`, not from the original GraphQL input and not by re-reading the aggregate
  after commit;
- the transactional step returns the audit fact together with the `OperationResult` and change
  hints; the fact must describe only the actually committed changes of this public operation;
- `payload.audit.operations` preserves the input `position`; with partial apply, it includes only
  operations with `applied: true` that actually changed the state;
- an owned entity is specified in `target`, but the event `subject` and `audit.aggregate` always
  point to the aggregate root;
- create/delete use one synthetic operation with `position: 0`; delete does not perform a
  post-commit read of the deleted record;
- raw GraphQL input, a full entity snapshot, `OperationResult.errors`, request metadata, and an
  arbitrary domain event payload must not be copied into the audit envelope;
- `actor` is located in the standard event envelope and is taken from the trusted workflow context:
  Admin user, service, or system; the name, email, and other actor snapshots are not put into the
  audit payload;
- the event timestamp, event ID, and monotonic subject sequence are assigned by the events service;
  the mutation workflow does not generate them for the audit on its own;
- a no-op, a prevalidation failure, and a fully unsuccessful request do not create an aggregate
  event or an audit entry; auditing of unsuccessful attempts belongs to a separate security/activity
  contract;
- a missing mandatory audit envelope or an invalid audit field contract is an error of durable event
  publication and must not be silently ignored.

#### PII masking

PII and secrets must be removed or masked by the producer before `events.emit` is called. Masking
only in the audit event handler is not allowed, because the events service already stores the event
payload before dispatching it to subscribers.

Each bounded context defines a code-owned allowlist of audit fields:

- the value of a non-PII field may be stored only if the policy explicitly allows it;
- for PII, only the semantic path/action and a value with the state `MASKED` or `OMITTED` are
  stored;
- passwords, credentials, tokens, charge secrets, and similar secret fields are not included;
- an unknown field path is handled fail-closed and is not turned into an automatically allowed audit
  value;
- the audit service re-validates the envelope at ingestion, but this check is a second line of
  defense and does not replace producer-side sanitisation.

Audit facts are part of the durable step result: workflow replay restores them from the checkpoint,
does not recompute them from the current state, and does not change the already published historical
meaning.

Side effects that depend on the event are performed by subscribers. They must not create a second
direct write path to the owner's aggregate.

## Forbidden variants

- separate CRUD mutations for an aggregate's owned entities;
- separate `publish`, `unpublish`, `move`, `attach`, `detach`, `setMedia` mutations instead of
  operations;
- deleting the aggregate root through an `<aggregate>Update` operation instead of a separate
  `<aggregate>Delete` mutation and durable workflow;
- a resolver that sequentially calls several write scripts or repositories;
- an `<aggregate>Create` that writes directly, does not start a durable workflow, or does not
  publish `<aggregate>Created` after commit;
- an `<aggregate>Delete` that writes directly, does not start a durable workflow, or does not
  publish `<aggregate>Deleted` after commit;
- a DB write in a regular `@WorkflowStep()`;
- `broker.runWorkflow()` or `broker.runSaga()` inside `@WorkflowStep()`, `@SideEffectStep()`, or
  `@TransactionalStep()`;
- a broker/event emit inside `@TransactionalStep()`;
- an event emit after returning from a non-durable resolver without a durable parent workflow;
- an aggregate lifecycle event without the mandatory sanitised `payload.audit`;
- building the audit envelope from raw mutation input, a post-commit aggregate read, or an
  unverified event payload instead of checkpointed transactional step results;
- masking PII only in the audit consumer after the original event payload has been stored;
- a separate audit event or a direct `audit.*` call from a mutation workflow instead of a durable
  subscription to the existing `<aggregate>Created|Updated|Deleted` event;
- an external side effect and a database write in a shared transactional function;
- CAS/optimistic locking at any layer, from the database schema and repository to the workflow, API,
  and UI;
- a version/revision/timestamp/hash predicate, read-compare-write, or affected-row conflict used as
  a CAS precondition;
- a custom outbox table, publish queue, or polling worker;
- `source: "content"`, a request ID, a resolver-generated UUID, or an explicit workflow ID as the
  idempotency identity of a root Admin aggregate mutation;
- computing `requestTimestamp` inside the resolver/workflow or including the timestamp in the
  semantic content hash;
- a local cache/mutex/status lookup instead of atomic time-window resolution in `WorkflowRegistry`;
- starting `<aggregate>Update` without a partitioned queue, with a partition key wider or narrower
  than the aggregate instance, or with a repeated queue entry for a time-window duplicate;
- an alternative internal endpoint that bypasses the aggregate workflow for the same operation.
- a batch mutation that duplicates single-aggregate operations in separate scripts/repositories or
  is used as an alternative write path for a single aggregate without a documented semantic command;
- batch input without non-empty validation, explicit size limits, full request-level prevalidation,
  and a stable mapping of input positions to results and error paths;
- a batch coordinator with a single batch-wide partition key, bypassing the child aggregate queue, a
  random child identity, or claimed all-or-nothing atomicity on top of independently committing
  workflows;
- synchronous execution of all aggregate groups within the GraphQL response instead of a durable
  job, in-memory progress, or execution errors that are not stored in job items;
- overlapping batch jobs without an aggregate fence/supersession contract, or applying an operation
  after the corresponding item has moved to `CANCELLED` or `SUPERSEDED`;
- a workflow file or the scripts it owns outside the workflow's own folder;
- reusing one script in several workflows, or importing one workflow's DTOs into another workflow as
  a way to share a business contract;
- using `aggregate` in the names of concrete business-domain entities, DTOs, scripts, operations,
  GraphQL contracts, events, or identifiers instead of the actual name of the domain entity.

## Review checklist

Before adding or changing an Admin mutation, check that:

1. All writes of an aggregate that is kept are available through a single `<aggregate>Update` with
   `operations`; deleting the aggregate root itself is available only through a separate
   `<aggregate>Delete`.
2. Owned entity CRUD and lifecycle changes, except deleting the aggregate root, are represented as
   operations, not separate mutations.
3. The resolver only decodes/maps the input and starts a durable workflow, including for the
   lifecycle commands `<aggregate>Create` and `<aggregate>Delete`.
4. Each workflow is registered as `<service>.<aggregate>Update`, `<service>.<aggregate>Create`, or
   `<service>.<aggregate>Delete`; the root resolver starts it with `source: "time-window"`,
   `organizationId`, semantic `resourceId`/`operation`/`content`, the transport-assigned
   `requestTimestamp`, and `windowMs: 5_000`.
5. Each database operation is performed in `@TransactionalStep()`.
6. Aggregate-wide invariants are checked before incompatible writes.
7. `operationResults` preserve the input order and exact GraphQL error paths.
8. Direct external calls are in `@SideEffectStep()`, and child workflows/sagas are marked with
   `@ChildWorkflowStep()` and started from the workflow body; there are none inside transactional
   steps.
9. `<aggregate>Updated`, `<aggregate>Created`, or `<aggregate>Deleted` is published durably after
   commit and only upon an actual change, creation, or deletion.
10. A repeated semantic request within five seconds gets the same result/in-flight workflow;
    workflow replay does not duplicate writes and events, a duplicate does not create a new queue
    entry, and volatile request metadata is not part of the hash.
11. `<aggregate>Update` is started in a registered partitioned queue with the key
    `projectId:aggregateType:aggregateId`; concurrent updates of one aggregate run in order, while
    updates of different aggregates may run in parallel.
12. A new endpoint does not create a second write path to the same aggregate.
13. Any exception to the unified mutation rule is documented as a separate architecture decision.
14. There are no CAS columns, predicates, tokens, stale-object conflicts, or client retry protocol
    on the write path.
15. A new workflow with operations extends `AggregateUpdateWorkflow`; the plan covers each input
    position exactly once, and batch outcomes are matched by position, not by the order of the
    script response.
16. The workflow does not contain the domain implementation of all operations: its dependencies are
    injected via DI, dispatch is exhaustive, and complex validation/calculation is moved to typed
    scripts or services.
17. Workflow input and results are immutable; read scripts are type-safe, without an `unknown as T`
    cast.
18. Size limits are set for batch input; prevalidation contains no N+1 reads and checks
    combination/cardinality calculations for overflow.
19. The aggregate lifecycle event contains a valid `payload.audit`; update audit facts are restored
    from checkpointed step results, preserve the input position, and include only actually applied
    changes.
20. Audit values pass the producer-side allowlist and PII masking before `events.emit`; raw input,
    full snapshots, secrets, and volatile request metadata are absent from the audit envelope.
21. A multi-aggregate batch mutation is implemented as a durable asynchronous job with a persistent
    job/item lifecycle, progress, cancellation, and execution errors available after the mutation
    response.
22. Batch items use the canonical mapper, internal operations, and the `<aggregate>Update` child
    workflow; the resolver and the coordinator do not perform aggregate domain writes directly.
23. Batch input is non-empty and bounded by aggregate items and total operations; all IDs,
    request-level invariants, and the canonical mapping are checked before the durable start, and
    database prevalidation is completed before the first child update.
24. Duplicates are grouped deterministically by `(inputItemPosition, operationPosition)`; job items
    preserve the public identity/path of each operation, and child results are matched by position.
25. Jobs/items/fences are created in a durable transactional step; overlapping jobs use the
    aggregate fence and `SUPERSEDED`, and cancellation does not roll back committed operations.
26. The coordinator uses `time-window` idempotency without volatile content; child workflows have a
    stable parent-derived identity and the canonical aggregate partition key.
27. Partial apply across aggregates is explicitly reflected in terminal item statuses; aggregate
    events and audit are published by each child workflow only after its commit and are not
    duplicated by the coordinator.
28. Each concrete workflow is located in its own folder together with all the scripts it owns and a
    separate `dto` folder; scripts are not reused across workflows.
29. Concrete business-domain code and contracts use domain entity names and do not introduce
    `aggregate` as the name of an entity, DTO, operation, script, event, or identifier.

## Related documents

- [[specs/docs/patterns/admin-graphql-layer]] — Admin GraphQL client layer structure
- [[specs/docs/packages/workflow-runtime/workflows]] — replay and durable step rules
- [[specs/docs/packages/workflow-runtime/transactional-steps]] — transactional boundary for database
  writes
- [[specs/docs/architecture/transactional-outbox]] — durable delivery without a custom outbox

## Organization logo preparation

IAM may prepare an independently releasable logo attachment after checking the whole group. It
performs this call outside the write transaction. Only the durable decision authorizes release of a
previous, unused or rejected attachment. An unknown commit outcome authorizes no cleanup. Media and
event acknowledgements precede completion.

## IAM execution and recovery

Resolve the actor and tenant before looking up the command window. Lock the command receipt, then
the organization, sorted project rows, memberships, users, roles and grants in the IAM transaction.
Rebuild a changed dependency set in a fresh transaction. The database journal and command result
commit with the write. Keep Media and Events outside this transaction.

For a failed organization update, inspect the accepted registry binding, execution status and IAM
outcome. The internal IAM action `recoverOrganizationUpdate` takes the original organization, actor,
command ID and request hash. It rejects active and operator-cancelled work. It returns a completed
receipt directly. For pending work the organization queue resumes only the outstanding attachment
and publication. A recorded preparation without a result must be fenced under the command lock
before release. Missing evidence stops recovery.

Deploy the API and worker with the same execution version. Keep old handlers until their active
commands and outstanding effects drain. When stopping a rollout, pause new admissions for the
affected version and reconcile the IAM receipts with Media and Events before removing the worker.
Never run a grouped handler over a checkpoint from a per-position handler.

## Instance history

Capture applied groups in the transactional result and publish each group through Events after
commit. The admission path may call `audit.recordPlatformAction` only for a granted denial or
disclosure. Bind retries to the same action ID and immutable evidence. Withhold the disclosure until
the receipt matches. Report a failed denial write while keeping the request denied.
