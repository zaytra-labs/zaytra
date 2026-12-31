---
tags:
  - service-runtime
  - broker
  - action
  - inter-service
  - communication
related:
  - service-runtime/index
  - service-runtime/nestjs-modules
  - service-runtime/base-classes
  - dbos
---

# ServiceBroker

The central hub for action registration and inter-service communication.

## Overview

`ServiceBroker` is the foundation of communication in the service-runtime architecture:

1. **Action Registry** — Register and discover service actions
2. **Inter-Service Calls** — Call actions across service boundaries
3. **Workflow Execution** — Run durable workflows via DBOS integration
4. **Saga Execution** — Run compensating transactions with automatic rollback
5. **Health Monitoring** — Track registered actions and service health

## Role-based routing

The target model is described in [[specs/docs/architecture/runtime-execution-roles]]. Actions and
workflow acceptance are routed to the service's API owner. The local path is allowed only when this
service has the API role in the current runtime. A worker with the domain model loaded does not get
the right to serve an action locally. An accepted workflow job is passed to the assigned queue and
executed by the group's worker, including when roles are combined in a single process.

The outgoing identity is resolved from the service assignment and role. API, worker and scheduler
can represent the same service, but do not bypass authorization of the target operation. Ready API
replicas are reachable at a shared address; a worker is not part of this route without the API role.
The command catalog is separate from starting the executing modules; status and result are not bound
to a specific worker.

## Internal transport

`BrokerRuntimeRouter` extracts the service from the qualified name and compares its API owner with
`global.runtime`. For a local owner, `ServiceBroker` calls the shared `ActionRegistry` or
`WorkflowRegistry`. For a remote owner, `BrokerHttpClient` uses the versioned internal action and
workflow endpoints.

`BrokerHttpServer` verifies the calling runtime's credential, its right to represent `sourceService`
and ownership of the target service. `ZAYTRA_BROKER_TOKEN` contains the current process's
credential, and `ZAYTRA_BROKER_TOKENS` is a JSON object with the credentials of known runtimes. Both
values are required for a distributed topology and for any production runtime. Without a credential,
the internal endpoint rejects the request and does not return the manifest.

Remote manifests are updated as atomic snapshots. A failed update keeps the previous snapshot, so a
temporary unavailability of the owner does not remove known actions and workflows. Until the first
snapshot is loaded successfully, lookups of actions, metadata and workflows return the temporary
error `BROKER_MANIFEST_UNAVAILABLE`. A missing snapshot is not treated as an empty catalog: Events
delivery planning is aborted before event processing is acknowledged and can be retried after
loading.

On shutdown, the broker immediately stops accepting calls and waits for active HTTP connections to
close for no longer than `shutdownTimeoutMs` (default 30 seconds). When the timeout expires,
connections are closed forcibly; a lost response means an unknown operation outcome.

## Injection

Inject the broker with `@InjectBroker(serviceName)`:

```typescript
import { Injectable } from "@nestjs/common";
import { InjectBroker, ServiceBroker } from "@zaytra/service-runtime";

@Injectable()
class QuotaService {
  constructor(@InjectBroker("quota") private broker: ServiceBroker) {}
}
```

## Action Naming Convention

Actions use qualified names: `{serviceName}.{actionName}`.

```typescript
// Service: "quota"
// Action name: "getQuota"
// Full name: "quota.getQuota"

// Registration (automatic prefix)
broker.register("getQuota", handler);

// Call with the required full name
await broker.call("quota.getQuota", { documentId });
```

## Trusted Caller Context

Broker handlers receive `BrokerCallContext` as the second argument. The caller identity is created
by the broker infrastructure and is never read from the action payload:

```typescript
async updateResource(
  params: UpdateResourceInput,
  context: BrokerCallContext,
) {
  context.caller.kind;    // "action" | "event"
  context.caller.service; // e.g. "iam"
}
```

A nested broker call uses the service executing it as the immediate caller. Event dispatch creates
an event caller from the persisted event producer. Only the events service can create event caller
contexts.

`events.emit` also does not accept a producer service in its public input. The calling broker
injects its configured service name before starting the durable workflow, and the events service
persists that value as `event.source`.

Authorization inputs must not contain the calling service name. The independent `@ProtectedResource`
boundary passes only the concrete resource identity to `iam.authorizeProtectedResource`; IAM
compares its binding with `context.caller.service`. Ordinary `@Policy`/`iam.authorize` inputs remain
pure RBAC and contain no protected resource fields.

## API Reference

### register()

Register a local action handler:

```typescript
broker.register(
  actionName: string,
  handler: ActionHandler,
  metadata?: ActionMetadata
): void

// Example
broker.register(
  "getQuota",
  async (params: { documentId: string }) => {
    return quotaRepository.findByDocumentId(params.documentId);
  },
  { description: "Get quota level for a document" }
);
```

**Note:** The `@Action` decorator handles registration automatically. Manual registration is rarely
needed.

### call()

Call a registered action:

```typescript
broker.call<TResult>(
  action: string,
  params?: Record<string, unknown>
): Promise<TResult>

// Examples
const quota = await broker.call<QuotaLevel>("quota.getQuota", {
  documentId: "prod_123",
});

const user = await broker.call<User>("iam.getCurrentUser", {
  userId: "user_456",
});

// Call action in same service
const document = await broker.call<Document>("documents.getDocument", {
  id: documentId,
});
```

**Error handling:**

```typescript
try {
  await broker.call("quota.reserveQuota", { documentId, quantity });
} catch (error) {
  if (error instanceof ValidationError) {
    // Input validation failed
  } else if (error instanceof AuthorizationError) {
    // Permission denied
  } else if (error instanceof KernelError) {
    // Domain error
  }
}
```

### callEvent()

Execute an event handler with the trusted producer identity. This API is reserved for the events
service; ordinary services use `call()`:

```typescript
await eventsBroker.callEvent("notifications.projectCreated", { event, delivery }, event.source);
```

The handler receives `caller.kind === "event"`, and `caller.service` equals the persisted producer.

The handler may await `runWorkflow("events.emit", ...)`: this workflow persists the event and
enqueues the organization coordinator without waiting for delivery. Awaiting `events.dispatch`,
`events.dispatchPage`, `events.dispatchFollowUp`, `events.settlePage`, `events.deliver` or
`events.deliverAttempt` via `runWorkflow`/`runSaga`, requesting their result via
`getWorkflowResult`, and the `events.awaitDelivery` action are rejected with
`EVENT_DELIVERY_WAIT_FORBIDDEN`. The check is performed before starting and before sending a remote
call. Nested actions keep the restriction in the internal `eventHandler` context field, including
HTTP calls; the immediate `caller` is still determined by the calling service. `startWorkflow` is
allowed because it only waits for durable acceptance of the job. The internal registry and DBOS
handles must not be used to bypass this contract.

### hasAction()

Check whether an action exists:

```typescript
broker.hasAction(action: string): boolean

// Example
if (broker.hasAction("charges.processCharge")) {
  await broker.call("charges.processCharge", { invoiceId });
} else {
  logger.warn("Charge service not available");
}
```

### getActionMetadata()

Get action metadata:

```typescript
broker.getActionMetadata(action: string): ActionMetadata | undefined

// Example
const meta = broker.getActionMetadata("quota.reserveQuota");
console.log(meta?.description);  // "Reserve quota for invoice"
console.log(meta?.schema);       // Zod schema if defined
```

### runWorkflow()

Run a durable workflow:

For a root call, pass a verified `ResolvedAdminAccessContext` in `options.adminContext`. Before DBOS
starts, the broker evaluates every `@Policy` declared on `run` against that context. Root workflows
manually repeat all policies required by their nested workflows.

```typescript
broker.runWorkflow<TResult>(
  name: string,
  params: Record<string, unknown>,
  idempotencyContext: IdempotencyContext,
  options?: BrokerWorkflowStartOptions
): Promise<TResult>

// Example
const result = await broker.runWorkflow<InvoiceResult>(
  "invoices.createInvoice",
  {
    items: invoiceItems,
    contactId: "cust_123",
  },
  {
    source: "workflow",
    workflowId: parentWorkflowId,
    stepId: "createInvoice",
  },
  { adminContext: ctx.adminContext },
);
```

The broker derives `callerService` from the bound service and `scope.instanceId` from
`workflows.instance_id`. It sends a `WorkflowExecutionContext` to DBOS. User authorization contains
the subject, session ID, mode, admission time and the grant ID, scopes, deadline and expiry source.
Keep access tokens, refresh credentials and permission snapshots out of workflow input.

Tenant workflows require a verified organization and may also select a project belonging to it. Use
`authorization: "account"` for the current subject's own operations. These run at instance scope
even when the caller has a selected tenant. Operator starts are disabled.

Declare each background operation with its allowed callers and target scope. For example, the
receiving service can declare an organization-level operation like this.

```typescript
@Workflow("reconcile", {
  serviceAccess: { callers: ["inventory"], scope: "organization" },
})
async run(input: ReconcileInput) {
  // The trusted binding is available via this.workflowExecution on BrokerWorkflows.
  return this.reconcile(input);
}
```

An independent service call can supply
`{ workflowContext: { scope: { kind: "organization", organizationId } } }`. For project access,
supply `projectId` too. Instance operations need no target. IAM checks organization and project
ownership. `callers: "registered"` is reserved for operations available to every registered service.
A service grant cannot satisfy a user policy.

For a child call, pass `{ workflowContext: this.workflowExecution }`. The broker binds the calling
service and keeps the original scope and authorization. Event publishers can use
`eventWorkflowContext(organizationId, this.workflowExecution)`. Never combine `adminContext` and
`workflowContext`. A denied operation returns an authorization error. An unavailable IAM check
returns `AUTH_UNAVAILABLE` so callers can retry safely.

### runSaga()

Run a saga with automatic compensation:

Saga policies use the same pre-authorization as workflows.

```typescript
broker.runSaga<TResult>(
  name: string,
  params: Record<string, unknown>,
  idempotencyContext: IdempotencyContext,
  options?: BrokerWorkflowStartOptions
): Promise<SagaResult<TResult>>

// Example
const result = await broker.runSaga<InvoiceResult>(
  "invoices.processInvoice",
  { invoiceId: "order_123" },
  {
    source: "content",
    resourceId: "order_123",
    operation: "processInvoice",
  }
);

if (result.status === "completed") {
  console.log(result.data);
} else if (result.status === "compensated") {
  console.log("Saga rolled back:", result.compensationErrors);
}
```

### hasWorkflow()

Check whether a workflow exists:

```typescript
broker.hasWorkflow(name: string): boolean

// Example
if (broker.hasWorkflow("invoices.createInvoice")) {
  await broker.runWorkflow("invoices.createInvoice", params, ctx);
}
```

### getWorkflowRegistry()

Get the internal WorkflowRegistry:

```typescript
broker.getWorkflowRegistry(): WorkflowRegistry

// Example
const registry = broker.getWorkflowRegistry();
const handle = await registry.getWorkflowHandle(workflowId);
const status = await handle.getStatus();
```

### getHealth()

Get a health check snapshot:

```typescript
broker.getHealth(): BrokerHealth

// Example
const health = broker.getHealth();
console.log({
  serviceName: health.serviceName,
  actionsCount: health.actionsCount,
  workflowsCount: health.workflowsCount,
  sagasCount: health.sagasCount,
});
```

## IdempotencyContext

Context for ensuring idempotent workflow/saga execution:

```typescript
interface IdempotencyContext {
  source: "workflow" | "content" | "manual";
  workflowId?: string; // Parent workflow ID (source: "workflow")
  stepId?: string; // Step identifier (source: "workflow")
  resourceId?: string; // Resource ID (source: "content")
  operation?: string; // Operation name (source: "content")
  idempotencyKey?: string; // Manual key (source: "manual")
}
```

### Usage Patterns

```typescript
// From within a workflow step
const ctx: IdempotencyContext = {
  source: "workflow",
  workflowId: currentWorkflowId,
  stepId: "reserveQuota",
};

// For content-based idempotency (e.g., invoice processing)
const ctx: IdempotencyContext = {
  source: "content",
  resourceId: invoiceId,
  operation: "processCharge",
};

// Manual idempotency key
const ctx: IdempotencyContext = {
  source: "manual",
  idempotencyKey: `import-${batchId}-${rowNumber}`,
};
```

## Type Definitions

```typescript
// Action handler type
type ActionHandler<TParams = unknown, TResult = unknown> = (params: TParams) => Promise<TResult>;

// Action metadata
interface ActionMetadata {
  description?: string;
  schema?: ZodSchema;
  policy?: PolicyConfig;
  tags?: string[];
}

// Broker options
interface ServiceBrokerOptions {
  serviceName: string;
  logger?: Logger;
}

// Health snapshot
interface BrokerHealth {
  serviceName: string;
  actionsCount: number;
  workflowsCount: number;
  sagasCount: number;
  registeredActions: string[];
}
```

## Common Patterns

### Cross-Service Data Fetching

```typescript
@Injectable()
class InvoiceService {
  constructor(@InjectBroker("invoices") private broker: ServiceBroker) {}

  async enrichInvoiceWithDetails(invoiceId: string): Promise<EnrichedInvoice> {
    const invoice = await this.invoiceRepository.findById(invoiceId);

    // Fetch data from other services in parallel
    const [contact, files] = await Promise.all([
      this.broker.call<Contact>("iam.getUser", { userId: invoice.contactId }),
      this.broker.call<File[]>("media.resolveFiles", {
        ids: invoice.attachments.map((a) => a.fileId),
      }),
    ]);

    return { ...invoice, contact, files };
  }
}
```

### Conditional Service Calls

```typescript
async processCharge(invoiceId: string, method: ChargeMethod) {
  const action = `charges.process${method.type}`;

  if (!this.broker.hasAction(action)) {
    throw new KernelError(
      `Charge method ${method.type} not supported`,
      "UNSUPPORTED_CHARGE_METHOD"
    );
  }

  return this.broker.call(action, { invoiceId, method });
}
```

### Workflow Orchestration

```typescript
@Injectable()
class SubmissionWorkflow extends BrokerWorkflows<SubmissionInput, SubmissionResult> {
  @Workflow("submission")
  async run(input: SubmissionInput): Promise<SubmissionResult> {
    // Step 1: Validate draft
    const draft = await this.broker.call<Draft>("submission.validateDraft", {
      draftId: input.draftId,
    });

    // Step 2: Reserve quota (via saga for compensation)
    const reservation = await this.broker.runSaga<Reservation>(
      "quota.reserveItems",
      { items: draft.items },
      { source: "workflow", workflowId: this.workflowId, stepId: "reserve" },
    );

    // Step 3: Process charge
    const charge = await this.broker.call<Charge>("charges.charge", {
      amount: draft.total,
      method: input.chargeMethod,
    });

    // Step 4: Create invoice
    const invoice = await this.broker.call<Invoice>("invoices.create", {
      draft,
      charge,
      reservation,
    });

    return { invoiceId: invoice.id, status: "completed" };
  }
}
```

## Related documentation

- [[specs/docs/packages/service-runtime/base-classes]] — BrokerActions for declarative action
  registration
- [[specs/docs/packages/service-runtime/decorators]] — @Action, @Policy decorators
- [[specs/docs/packages/service-runtime/nestjs-modules]] — BrokerModule configuration
- [[specs/docs/packages/workflow-runtime/index|DBOS]] — Workflow and saga engine details
