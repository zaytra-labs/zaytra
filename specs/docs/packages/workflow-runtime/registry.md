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

### start()

Starts a workflow and returns a handle immediately:

```typescript
const handle = await registry.start<TInput, TOutput>(
  name: string,
  params: TInput,
  idempotencyContext: IdempotencyContext
): Promise<WorkflowHandle<TOutput>>
```

**Example:**

```typescript
const handle = await this.registry.start<InvoiceInput, SagaResult<InvoiceResult>>(
  "invoices.createInvoice",
  invoiceInput,
  {
    source: "client",
    clientKey: req.headers["idempotency-key"],
    tenantId: ctx.organizationId,
    apiKeyId: ctx.apiKey.id,
  },
);

// Return the workflow ID immediately
return { workflowId: handle.workflowId };
```

### run()

Starts a workflow and waits for it to complete:

```typescript
const result = await registry.run<TInput, TOutput>(
  name: string,
  params: TInput,
  idempotencyContext: IdempotencyContext
): Promise<TOutput>
```

**Example:**

```typescript
const result = await this.registry.run<InvoiceInput, SagaResult<InvoiceResult>>(
  "invoices.createInvoice",
  invoiceInput,
  {
    source: "workflow",
    workflowId: parentWorkflowId,
    stepId: "createInvoice",
  },
);

if (result.success) {
  console.log("Invoice created:", result.data.invoiceId);
}
```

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
});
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
const handle = await registry.start("invoices.createInvoice", input, ctx);

// Non-blocking: continue with other work
doOtherWork();

// Wait for completion
const result = await handle.getResult();
```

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

Returns a handle to an existing workflow by ID:

```typescript
const handle = registry.retrieve<TResult>(workflowId: string): WorkflowHandle<TResult>
```

**Example:**

```typescript
@Get(":workflowId/status")
async getStatus(@Param("workflowId") workflowId: string) {
  const handle = this.registry.retrieve<SagaResult<InvoiceResult>>(workflowId);
  const status = await handle.getStatus();

  return {
    workflowId,
    status: status?.status ?? "UNKNOWN",
  };
}

@Get(":workflowId/result")
async getResult(@Param("workflowId") workflowId: string) {
  const handle = this.registry.retrieve<SagaResult<InvoiceResult>>(workflowId);
  return handle.getResult();  // Waits for completion
}
```

### Deleted history

The history of a completed workflow is deleted by Workflow Control (after one hour by default). If
there is no record, `getResult()` fails with `WorkflowResultUnavailableError`
(`WORKFLOW_RESULT_UNAVAILABLE`, not retryable) instead of waiting forever; the broker returns the
same error for local and remote result reads. `getStatus()` returns `null`, which means "not
running". The request hash check after start is skipped if the admitted record has already been
deleted. An outcome needed after completion is stored in a domain table:
[[specs/docs/patterns/workflow-outcomes]].

### scheduledTasks

`registry.scheduledTasks` (`ScheduledTaskRuns`) claims, releases and closes scheduled task buckets
in `workflow_control.scheduled_task_run` via a direct connection to the system database. Services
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
  await registry.start("invoices.createInvoice", input, ctx);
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

## Workflow tenant attributes

Every project-scoped workflow must carry the shared input context
`context: { organizationId, projectId }`. The types `WorkflowTenantInput` and
`WorkflowTenantContext` are available for this contract; the extended `DurableWorkflowContext`
inherits the same tenant contract.

When admitting a command, `WorkflowRegistry` extracts the single consistent values of
`organizationId` and `projectId` from the persisted input and writes them to DBOS attributes as
`zaytraOrganizationId` and `zaytraProjectId`. The verified authorization context takes precedence
over the input. Nested orchestration inputs, including event groups, are supported by the same
mechanism.

If the input contains several different `organizationId` or `projectId` values, the registry does
not assign a tenant from the input: an ambiguous workflow must not be shown as belonging to a single
project. Global maintenance workflows without a project scope also remain without `zaytraProjectId`.

Workflow Control uses only these DBOS attributes and does not parse the stored input on every read.
The change applies to new starts; existing DBOS rows are not rewritten.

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
physical queues with a budget of 32. `organizationId` and `projectId` are extracted by the same safe
input traversal that produces the tenant attributes. A missing or ambiguous ID or discriminator
rejects the command before enqueue. A manual `queuePartitionKey` is not allowed for queues with the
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

## Controller pattern

A common pattern for exposing workflow operations via a REST API:

```typescript
@Controller("invoices")
export class InvoicesController {
  constructor(private readonly registry: WorkflowRegistry) {}

  @Post()
  async createInvoice(
    @Body() input: InvoiceInput,
    @Headers("idempotency-key") idempotencyKey: string,
    @Req() req: AuthenticatedRequest,
  ) {
    const handle = await this.registry.start<InvoiceInput, SagaResult<InvoiceResult>>(
      "invoices.createInvoice",
      input,
      {
        source: "client",
        clientKey: idempotencyKey,
        tenantId: req.user.organizationId,
        apiKeyId: req.apiKey.id,
      },
    );

    return {
      workflowId: handle.workflowId,
      status: "PENDING",
    };
  }

  @Get(":workflowId")
  async getWorkflow(@Param("workflowId") workflowId: string) {
    const handle = this.registry.retrieve<SagaResult<InvoiceResult>>(workflowId);
    const status = await handle.getStatus();

    if (!status) {
      throw new NotFoundException("Workflow not found");
    }

    return {
      workflowId,
      status: status.status,
      // Don't include result unless completed
      ...(status.status === "SUCCESS" && {
        result: await handle.getResult(),
      }),
    };
  }

  @Get(":workflowId/await")
  async awaitWorkflow(@Param("workflowId") workflowId: string) {
    const handle = this.registry.retrieve<SagaResult<InvoiceResult>>(workflowId);

    // Long-poll: wait for completion
    const result = await handle.getResult();

    return {
      workflowId,
      status: result.success ? "SUCCESS" : "ERROR",
      result,
    };
  }
}
```

## GraphQL pattern

Usage with a GraphQL resolver:

```typescript
@Resolver()
class InvoiceMutationResolver {
  constructor(private readonly registry: WorkflowRegistry) {}

  @Mutation()
  async invoiceCreate(
    @Args("input") input: InvoiceInput,
    @Context() ctx: GraphQLContext,
  ): Promise<InvoiceCreatePayload> {
    const handle = await this.registry.start<InvoiceInput, SagaResult<InvoiceResult>>(
      "invoices.createInvoice",
      input,
      {
        source: "client",
        clientKey: ctx.idempotencyKey,
        tenantId: ctx.organizationId,
        apiKeyId: ctx.apiKeyId,
      },
    );

    return {
      workflowId: handle.workflowId,
      userErrors: [],
    };
  }
}

@Resolver("InvoiceWorkflow")
class InvoiceWorkflowResolver {
  constructor(private readonly registry: WorkflowRegistry) {}

  @ResolveField()
  async status(@Parent() workflow: { workflowId: string }): Promise<string> {
    const handle = this.registry.retrieve(workflow.workflowId);
    const status = await handle.getStatus();
    return status?.status ?? "UNKNOWN";
  }

  @ResolveField()
  async result(@Parent() workflow: { workflowId: string }): Promise<InvoiceResult | null> {
    const handle = this.registry.retrieve<SagaResult<InvoiceResult>>(workflow.workflowId);
    const status = await handle.getStatus();

    if (status?.status !== "SUCCESS") {
      return null;
    }

    const result = await handle.getResult();
    return result.success ? result.data : null;
  }
}
```

## Event handler pattern

Starting workflows from event handlers:

```typescript
@Injectable()
class InvoiceEventHandlers extends EventHandlers {
  constructor(
    @InjectBroker("invoices") broker: ServiceBroker,
    private readonly registry: WorkflowRegistry,
  ) {
    super(broker);
  }

  @EventHandler("charge.succeeded")
  async onChargeSucceeded(event: ChargeSucceededEvent): Promise<void> {
    await this.registry.start(
      "invoices.processInvoice",
      { invoiceId: event.invoiceId },
      {
        source: "content",
        resourceId: event.invoiceId,
        operation: "process",
      },
    );
  }

  @EventHandler("invoice.cancelled")
  async onInvoiceCancelled(event: InvoiceCancelledEvent): Promise<void> {
    await this.registry.run(
      "invoices.processRefund",
      { invoiceId: event.invoiceId, reason: event.reason },
      {
        source: "content",
        resourceId: event.invoiceId,
        operation: "refund",
      },
    );
  }
}
```

## Related documentation

- [[specs/docs/packages/workflow-runtime/index]] — Package overview
- [[specs/docs/packages/workflow-runtime/idempotency]] — Idempotency context strategies
- [[specs/docs/packages/workflow-runtime/workflows]] — Workflow implementation
- [[specs/docs/packages/workflow-runtime/sagas]] — Saga implementation

## Pausing physical queues

Trusted infrastructure code calls `WorkflowRegistry.pauseQueue(name)`, `wakeQueue(name)` and
`getQueueControlState(name)`. The result is `{ queueId, name, paused }`. The client uses the
application of the current runtime: another application's owned queue is rejected atomically with
the write; a shared queue is available to infrastructure. These methods are not routed through the
tenant workflow API or the broker.

A pause forbids new claims after commit but does not stop already admitted work. Enqueue, delayed
transitions and retries continue. A restart, re-registration with `always_update` and a concurrency
change preserve the pause. Wake resets the contention backoff and requests an early poll while
preserving limits. Repeating wake on an active queue does not speed up the next poll.

Deleting a queue ends its identity and pause while preserving its workflows. Re-creating the name
creates an active queue that can process the previous backlog. Cancel and dead-letter preserve the
route; resume without an override uses it, so a regular resume does not bypass the pause and stays
consistent with the signed admission. An explicit move requires a valid admission.

`queue_polling_batch_size` (1000) limits the number of queues in a readiness query;
`queue_polling_coalesce_ms` (50 ms) sets the shared window for collecting due deadlines. Individual
`queue_polling_interval_ms` values are preserved; coalescing adds up to one window of delay. Each
executor allows one readiness query, separate dispatch lanes and one metadata query. The pool size
must account for them together with wait/read polling, delayed transitions and control writes.

PostgreSQL holds the source of truth. Post-commit notifications speed up batched metadata reads, and
a reconcile every 1000 ms restores state after missed signals. A queue without a local worker budget
waits for a slot to free up without running readiness SQL. Readiness and metadata errors use an
independent bounded backoff; notifications do not bypass it.
