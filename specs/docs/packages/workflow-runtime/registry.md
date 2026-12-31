---
tags:
  - dbos
  - registry
  - workflow-handle
  - execution
related:
  - dbos/index
  - dbos/workflows
  - dbos/sagas
  - dbos/idempotency
---

# WorkflowRegistry

Central registry for starting and tracking workflows.

## Overview

`WorkflowRegistry` is a global NestJS injectable that manages all registered workflows and sagas. It
provides methods for starting workflows, obtaining handles and querying execution status.

## Dependency injection

```typescript
import { Injectable } from "@nestjs/common";
import { WorkflowRegistry } from "@zaytra/workflow-runtime";

@Injectable()
class InvoiceService {
  constructor(private readonly registry: WorkflowRegistry) {}
}
```

## Starting workflows

Resolvers, controllers and service handlers call `ServiceBroker`. The broker binds the verified
caller, deployment, authorization and service scope before it forwards a start to the API owner.
Only runtime code should call the underlying registry. A raw start without an execution context
fails before enqueue.

```typescript
// Inside the runtime, after broker admission
const handle = await registry.start<InvoiceInput, InvoiceResult>(
  "invoices.createInvoice",
  input,
  idempotency,
  options,
  execution,
);
```

`start` returns a handle. The registry's `run` method takes the same arguments and waits for the
result. A recoverable window command also needs the broker's fresh authorization callback on
`start` so that joining a previous command preserves the original binding.

## Starting a direct workflow from a checkpointed step

When `start()` is called inside a DBOS step, the registry admits the direct workflow via the DBOS
client into the internal queue `_dbos_internal_queue` of its API runtime. Calling
`DBOS.startWorkflow` directly from a step is forbidden by the SDK. The signed admission route stays
direct; the executor accepts the internal queue, as during recovery. Identity, the request hash
check, context and application version are preserved. The user queue and its slots are not used.

The entire broker/registry call must be inside a checkpointed step. Then a validation error before
admission is recorded as the attempt's result, and a retry after a lost acknowledgement joins the
admitted workflow by the same ID. On replay the start does not add nested function IDs to the
parent's history. Outside a step, starting a direct workflow keeps the direct SDK call.

## Choosing a queue when starting a direct workflow

The `direct` mode makes the API runtime the default place of execution. For an individual `start()`
or `run()` call, a queue can be passed as the fourth argument:

```typescript
await registry.start(name, input, idempotencyContext, {
  queueName: "bulk_operations",
  partition: "project",
}, execution);
```

Without `queueName`, the command runs in the API via DBOS. With a queue, the command is durably
admitted by the API owner and executed by that queue's worker. The broker passes the same parameters
locally and over HTTP. The `queued` mode keeps the mandatory queue from the declaration; it cannot
be overridden.

Available queues are the registered queues whose runtime loads the workflow's service. Workers
register the direct workflows of loaded services before readiness. An unknown queue or the absence
of a compatible route rejects the start before enqueue. The mere presence of a workflow on a worker
does not grant the right to execute it without signed admission by the API owner.

Queues with the `workflow` strategy require `partition: global | organization | project`. The
registry derives the partition key from the workflow name, scope and the verified tenant context. A
manual `queuePartitionKey` is not allowed. With the `explicit` strategy the caller passes
`enqueueOptions.queuePartitionKey`; for `aggregate_mutations` the registry adds the service to the
key. With the `command` strategy the key is the workflow name. A scope must not be passed for other
strategies or overridden for a `queued` workflow. `global` in the parameters of an individual direct
start does not change the declaration or the operation name.

The route (application name and queue) is stored in the signed admission proof together with the
DBOS arguments. Execution and recovery verify the assigned runtime and queue. A retry with the same
idempotent identity joins the existing execution; changing the queue does not move it. Queue
parameters are not part of the command's semantic identity.

The override is not inherited by child calls. The registry rejects a route if the declared
`waitsFor` chain returns to the same queue with the `explicit` strategy or without a partition. The
caller must not create undeclared synchronous cycles or wait for a child that needs a held slot.

## WorkflowHandle

A handle for tracking workflow execution:

```typescript
interface WorkflowHandle<TResult> {
  workflowId: string;
  getResult(): Promise<TResult>;
  getStatus(): Promise<DBOSWorkflowStatus | null>;
}
```

### getResult()

Waits for the workflow to complete and returns the result:

```typescript
const handle = await registry.start("invoices.createInvoice", input, idempotency, options, execution);

// Non-blocking: continue with other work
doOtherWork();

// Wait for completion
const result = await handle.getResult();
```

For an accepted workflow that is still running, the client polls for the result every 200 ms
during the first second of the wait. Longer waits use the SDK default interval and recheck
retention every five seconds. Result polling uses the client's concurrency limit. This setting
does not affect idle queues.

### getStatus()

Returns the current workflow status:

```typescript
const handle = registry.retrieve<InvoiceResult>(workflowId);
const status = await handle.getStatus();

console.log(status?.status);
// "PENDING" | "SUCCESS" | "ERROR" | "RETRIES_EXCEEDED" | "CANCELLED"
```

## Retrieving workflows

### retrieve()

The internal runtime can use `registry.retrieve<TResult>(workflowId)` to obtain a handle for
recovery. Request handlers must use `broker.getWorkflowStatus` or `broker.getWorkflowResult` with
the operation name, workflow ID and verified caller options. A workflow ID alone grants no read
access.

### Deleted history

The history of a completed workflow is deleted by the scheduler (after one hour by default). If
there is no record, `getResult()` fails with `WorkflowResultUnavailableError`
(`WORKFLOW_RESULT_UNAVAILABLE`, not retryable) instead of waiting forever; the broker returns the
same error for local and remote result reads. `getStatus()` returns `null`, which means "not
running". The request hash check after start is skipped if the admitted record has already been
deleted. An outcome needed after completion is stored in a domain table:
[[specs/docs/patterns/workflow-outcomes]].

### scheduledTasks

`registry.scheduledTasks` (`ScheduledTaskRuns`) claims, releases and closes scheduled task buckets
in `workflow_runtime.scheduled_task_run` via a direct connection to the system database. Services
use it via `broker.startScheduledWorkflow` and `broker.completeScheduledTask`.

## Registry methods

| Method                     | Description                                |
| -------------------------- | ------------------------------------------ |
| `start(name, params, ctx)` | Starts a workflow and returns a handle     |
| `run(name, params, ctx)`   | Starts a workflow and waits for the result |
| `retrieve(workflowId)`     | Returns a handle to an existing workflow   |
| `has(name)`                | Checks whether a workflow is registered    |
| `list()`                   | Returns the names of registered workflows  |

### has()

Checks whether a workflow is registered:

```typescript
if (registry.has("invoices.createInvoice")) {
  await registry.start("invoices.createInvoice", input, idempotency, options, execution);
} else {
  throw new Error("Invoice workflow not registered");
}
```

### list()

Gets the names of all registered workflows:

```typescript
const workflows = registry.list();
console.log(workflows);
// ["invoices.createInvoice", "invoices.cancelInvoice", "quota.syncQuota", ...]
```

## Workflow execution scope

Start commands through the broker. The registry requires a verified execution context, checks its
deployment and declaration and signs the input and context together for the assigned worker. An
account has instance scope and a tenant has organization scope, optionally narrowed to a project. A
service operation must explicitly permit the source service and target scope. Workers validate the
same binding before running user code.

DBOS attributes for the source service, instance, scope, organization, project, authorization kind
and subject come exclusively from this binding. An instance operation has no tenant attributes. The
registry rejects contradictory input context and ignores nested business objects when determining
scope. Custom attributes cannot override these values. Workflow reads must match the admitted
caller, operation, scope and subject.

For a recoverable command, the original context is kept with the command window. A retry from a
renewed session of the same subject can join the original command. A new session does not replace
the grant attached to work already admitted.

## Shared projection queue

`projection_updates` accepts an explicit `enqueueOptions.queuePartitionKey`. The registry adds the
service name and stores `[service, localKey]` without adding the workflow name: different operations
on the same projection must share a partition. Local keys for the index, invoice facts and snapshot
are distinguished by domain. The overall queue limit is 32, the per-partition limit is 1. The
`partition` scope parameter is not used for this queue.

## Workflow queue partition scope

A workflow in `background_operations`, `background_maintenance` and `bulk_operations` declares a
single scope in its runtime declaration. The specialized Events queues use the same contract:

- `global` — one instance of this type of work for the whole project;
- `organization` — one instance of this type of work per organization;
- `project` — one instance of this type of work per project.

The registry builds the key as a JSON array `[workflowName, scope, scopeId]`; the global key has the
form `[workflowName, "global"]`. A declaration may set `partitionDiscriminatorPath`: the registry
then reads a non-empty string from the durable input at that path and appends it to the end of the
key. Events reads `orderingKey` for delivery and handler attempts. The dispatch coordinator is
enqueued in a non-partitioned queue with per-organization deduplication, because DBOS does not allow
`deduplicationID` together with a partition key. Dispatch, delivery and attempts use separate
physical queues with a budget of 32. The verified service scope supplies `organizationId` and
`projectId`. A missing scope ID or discriminator rejects the command before enqueue. A manual `queuePartitionKey` is not allowed for queues with the
`workflow` strategy.

Each scope partition has concurrency `1`. The full workflow name is part of the key, so a child
workflow of a different type is not blocked by a waiting parent. Operations with a global scope in
the runtime declaration must end in `Global`, and executor classes in `GlobalWorkflow`.

## Workflow status

DBOS workflow statuses:

| Status             | Description                                 |
| ------------------ | ------------------------------------------- |
| `PENDING`          | Workflow is queued but has not started yet  |
| `SUCCESS`          | Workflow completed successfully             |
| `ERROR`            | Workflow failed with an error               |
| `RETRIES_EXCEEDED` | The maximum number of retries was exhausted |
| `CANCELLED`        | Workflow was cancelled                      |

## Controller and GraphQL patterns

Pass the identity from the authenticated request. Let the broker and registry derive the caller
and target from the verified context. Keep the same operation and identity when checking status
or retrieving the result.

```typescript
const operation = "invoices.createInvoice";
const options = { adminContext: ctx.adminContext };
const { workflowId } = await broker.startWorkflow(
  operation,
  input,
  { source: "client", clientKey: ctx.idempotencyKey, apiKeyId: ctx.apiKeyId },
  options,
);
const status = await broker.getWorkflowStatus(operation, workflowId, options);
const response = await broker.getWorkflowResult<InvoiceResult>(operation, workflowId, options);
if (!response.pending) return response.result;
return { workflowId, status: status?.status };
```

When a resolver needs the completed value in the same request, `broker.runWorkflow` waits for the
result. A child workflow passes the admitted parent via `workflowContext`. Its caller is the
service starting the child.

## Event handler pattern

A service operation may allow an event handler by declaring `serviceAccess` for the handler's
service and scope. Provide the resource target when there is no user session. The broker verifies
the target against IAM.

```typescript
await broker.startWorkflow(
  "invoices.processInvoice",
  { invoiceId: event.invoiceId },
  { source: "content", resourceId: event.invoiceId, operation: "process" },
  { workflowContext: { scope: { kind: "organization", organizationId: event.organizationId } } },
);
```

## Related documentation

- [[specs/docs/packages/workflow-runtime/index]] — Package overview
- [[specs/docs/packages/workflow-runtime/idempotency]] — Idempotency context strategies
- [[specs/docs/packages/workflow-runtime/workflows]] — Workflow implementation
- [[specs/docs/packages/workflow-runtime/sagas]] — Saga implementation

## Queue execution

The official DBOS scheduler claims work using the configured per-queue polling interval.
The workflow decorator checks the actual queue against the signed route before entering the body.
