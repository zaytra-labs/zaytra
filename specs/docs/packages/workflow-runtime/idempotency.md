---
tags:
  - dbos
  - idempotency
  - deduplication
  - workflow-id
related:
  - dbos/index
  - dbos/registry
---

# Idempotency

Deterministic workflow IDs prevent duplicate execution.

## Overview

Idempotent execution guarantees that starting the same workflow several times with the same
idempotency context results in only one execution. DBOS uses the workflow ID as the deduplication
key.

`@zaytra/workflow-runtime` provides four idempotency strategies:

| Strategy      | Use case                    | Key components                                       |
| ------------- | --------------------------- | ---------------------------------------------------- |
| `client`      | External API requests       | Client key, tenant, API key                          |
| `workflow`    | Service-initiated workflows | Parent workflow ID, step ID                          |
| `content`     | Content-based deduplication | Resource ID, operation, content hash                 |
| `time-window` | Short-term deduplication    | Resource ID, operation, hash and request time window |

## Client idempotency

For external API requests with an `Idempotency-Key` header:

```typescript
const handle = await registry.start("invoices.createInvoice", input, {
  source: "client",
  clientKey: req.headers["idempotency-key"], // Client-provided key
  tenantId: ctx.organizationId, // Tenant isolation
  apiKeyId: ctx.apiKey.id, // API key isolation
});
```

### Generated ID format

```
client:{sha256(v1:client:tenantId:apiKeyId:workflowName:clientKey)}
```

### Use cases

- REST API endpoints with an Idempotency-Key header;
- GraphQL mutations with a client-provided deduplication key;
- webhook handlers with external event IDs.

### Example: REST API

```typescript
@Post("invoices")
async createInvoice(
  @Body() input: InvoiceInput,
  @Headers("idempotency-key") idempotencyKey: string,
  @Req() req: AuthenticatedRequest,
) {
  if (!idempotencyKey) {
    throw new BadRequestException("Idempotency-Key header required");
  }

  const handle = await this.registry.start<InvoiceInput, SagaResult<InvoiceResult>>(
    "invoices.createInvoice",
    input,
    {
      source: "client",
      clientKey: idempotencyKey,
      tenantId: req.user.organizationId,
      apiKeyId: req.apiKey.id,
    }
  );

  return { workflowId: handle.workflowId };
}
```

### Interface

```typescript
interface ClientIdempotencyContext {
  source: "client";
  clientKey: string; // Client-provided idempotency key
  tenantId: string; // Tenant/organization ID
  apiKeyId: string; // API key ID
}
```

## Workflow idempotency

For service-initiated workflows (child workflows and event handlers):

```typescript
const handle = await registry.start("quota.syncQuota", input, {
  source: "workflow",
  workflowId: parentWorkflowId, // Parent workflow ID
  stepId: "syncQuota", // Step name
  callId: itemId, // Unique for fan-out
  tenantId: ctx.organizationId, // Optional tenant isolation
});
```

### Generated ID format

```
workflow:{sha256(v1:workflow:tenantId:workflowId:stepId:callId:workflowName)}
```

### Use cases

- fan-out patterns (processing multiple items);
- starting workflows from event handlers.

### Example: parent and child workflow

```typescript
@Workflow("processInvoice")
async run(input: InvoiceInput): Promise<InvoiceResult> {
  const invoiceId = await this.createInvoice(input);

  // Child workflow for each item (fan-out)
  for (const item of input.items) {
    await this.registry.start(
      "quota.reserveItem",
      { documentId: item.documentId, quantity: item.quantity },
      {
        source: "workflow",
        workflowId: getSagaContext().sagaId,  // This workflow's ID
        stepId: "reserveItem",
        callId: item.documentId,               // Unique per item
        tenantId: input.organizationId,
      }
    );
  }

  return { invoiceId };
}
```

### Interface

```typescript
interface WorkflowIdempotencyContext {
  source: "workflow";
  workflowId: string; // Parent workflow ID
  stepId: string; // Step identifier
  callId?: string; // Call-specific ID (for fan-out)
  tenantId?: string; // Optional tenant isolation
}
```

## Content idempotency

For idempotent updates (same content = one operation):

```typescript
const handle = await registry.start("documents.updateDocument", input, {
  source: "content",
  resourceId: input.documentId, // Resource being updated
  operation: "updateDocument", // Operation name
  content: input, // Content to hash
  tenantId: ctx.organizationId, // Optional tenant isolation
});
```

### Generated ID format

```
content:{sha256(v1:content:tenantId:resourceId:operation:contentHash:workflowName)}
```

### Use cases

- idempotent update operations;
- import/sync workflows with identical data;
- retry-safe mutations.

### Example: document update

```typescript
@Mutation()
async documentUpdate(
  @Args("id") id: string,
  @Args("input") input: DocumentUpdateInput,
  @Context() ctx: GraphQLContext,
): Promise<DocumentUpdatePayload> {
  const handle = await this.registry.start<DocumentUpdateInput, DocumentResult>(
    "documents.updateDocument",
    { id, ...input },
    {
      source: "content",
      resourceId: id,
      operation: "updateDocument",
      content: input,
      tenantId: ctx.organizationId,
    }
  );

  return { workflowId: handle.workflowId };
}
```

### Interface

```typescript
interface ContentIdempotencyContext {
  source: "content";
  resourceId: string; // Resource identifier
  operation: string; // Operation name
  content: unknown; // Content to hash
  tenantId?: string; // Optional tenant isolation
}
```

## Time-window idempotency

Use `time-window` when identical mutation content should reuse one workflow for a short time, but
the same content should run again later. The transport boundary assigns `requestTimestamp` once;
calling code must not use `Date.now()` inside a resolver or workflow.

```typescript
await registry.run("documents.documentUpdate", input, {
  source: "time-window",
  resourceId: input.documentId,
  operation: "documentUpdate",
  content: input.operations,
  requestTimestamp: ctx.requestTimestamp,
  windowMs: 5_000,
  organizationId: ctx.organizationId,
});
```

The timestamp is bucketed into `windowMs` intervals to produce deterministic IDs. The registry
serializes time-window resolution and the durable workflow start with a transaction-scoped
PostgreSQL advisory lock derived from the semantic content identity without the interval. At an
interval boundary the registry, under the same lock, checks the recorded request timestamp of the
previous interval, so identical content less than `windowMs` apart cannot race and start two
workflows. A completed workflow returns its stored result; a call made while it is running awaits
the same handle and does not start a duplicate. Invalid timestamps, window sizes or missing content
result in `INVALID_TIME_WINDOW_IDEMPOTENCY_CONTEXT` and a field-specific message.

Generated ID format:

```
time-window:{sha256(v1:time-window:tenantId:resourceId:operation:contentHash:windowMs:window:workflowName)}
```

## Retry after failure: `onFailed`

The `content` and `time-window` contexts accept `onFailed: "return" | "restart"` (default `return`).
With `restart`, retrying a command whose execution ended with `ERROR` or
`MAX_RECOVERY_ATTEMPTS_EXCEEDED` starts the next attempt generation with ID `{contentId}:r{k}` (the
first generation keeps the original ID). `CANCELLED` is not restarted. The request hash is checked
for every generation. The number of generations is limited by the module's `maxRestartGenerations`
(default `DEFAULT_MAX_RESTART_GENERATIONS = 25`), after which a retry gets
`WorkflowRestartBudgetExhaustedError` (`WORKFLOW_RESTART_BUDGET_EXHAUSTED`). The policy is used only
by internally idempotent commands: event handlers with an inbox keyed by event ID, and keyed
operations. Generation lookup works while their history is retained; after the history is deleted a
retry starts from the first generation (BR-f5e7).

## Content hashing helper

For manual content hashing:

```typescript
import { hashContent } from "@zaytra/workflow-runtime";

const contentHash = hashContent({
  code: "ABC-123",
  amount: 100,
  description: "Updated description",
});
// Returns: SHA256 of canonicalized JSON
```

### Canonicalization

Content is canonicalized before hashing:

- object keys are sorted alphabetically;
- `undefined` values are removed;
- consistent JSON serialization is used.

```typescript
// These produce the same hash:
hashContent({ b: 2, a: 1 });
hashContent({ a: 1, b: 2 });

// Different hashes:
hashContent({ a: 1 });
hashContent({ a: 2 });
```

## IdempotencyContext union

```typescript
type IdempotencyContext =
  | ClientIdempotencyContext
  | WorkflowIdempotencyContext
  | ContentIdempotencyContext
  | TimeWindowIdempotencyContext;
```

## Choosing a strategy

| Scenario                      | Strategy      | Reason                                                     |
| ----------------------------- | ------------- | ---------------------------------------------------------- |
| REST API with Idempotency-Key | `client`      | The client controls deduplication                          |
| GraphQL mutation              | `client`      | A request ID or custom header is used                      |
| Child workflow                | `workflow`    | The parent provides the context                            |
| Fan-out processing            | `workflow`    | A callId is used for each item                             |
| Event handler                 | `content`     | Event content determines uniqueness                        |
| Data import                   | `content`     | Same data = one operation                                  |
| Scheduled job                 | `content`     | Job parameters determine uniqueness                        |
| Debounced mutation            | `time-window` | Identical content reuses the workflow only within a window |

## Tenant isolation

All strategies support optional tenant isolation:

```typescript
// With tenant isolation
{
  source: "client",
  clientKey: "key-123",
  tenantId: "org_abc",      // Workflow ID includes tenant
  apiKeyId: "api_xyz",
}

// Same key, different tenants = different workflows
{
  source: "client",
  clientKey: "key-123",      // Same key
  tenantId: "org_def",       // Different tenant
  apiKeyId: "api_xyz",
}
// TWO separate workflows are created
```

## Best practices

### 1. Always pass an idempotency context

```typescript
// BAD: No idempotency context
await registry.start("invoices.createInvoice", input);

// GOOD: Explicit idempotency
await registry.start("invoices.createInvoice", input, {
  source: "client",
  clientKey: idempotencyKey,
  tenantId: orgId,
  apiKeyId: apiKeyId,
});
```

### 2. Use the appropriate strategy

```typescript
// API request → client
await registry.start("invoices.create", input, {
  source: "client",
  clientKey: headers["idempotency-key"],
  ...
});

// Child workflow → workflow
await registry.start("quota.reserve", input, {
  source: "workflow",
  workflowId: parentId,
  stepId: "reserve",
  ...
});

// Data sync → content
await registry.start("documents.sync", input, {
  source: "content",
  resourceId: documentId,
  operation: "sync",
  content: documentData,
  ...
});
```

### 3. Specify the tenant in multi-tenant setups

```typescript
// Multi-tenant application
await registry.start("invoices.create", input, {
  source: "client",
  clientKey: key,
  tenantId: ctx.organizationId, // Always include
  apiKeyId: ctx.apiKey.id,
});
```

### 4. Use a unique callId for fan-out

```typescript
// Processing multiple items
for (const item of items) {
  await registry.start(
    "process.item",
    { item },
    {
      source: "workflow",
      workflowId: parentId,
      stepId: "processItem",
      callId: item.id, // Unique per item
    },
  );
}
```

## Related documentation

- [[specs/docs/packages/workflow-runtime/index]] — Package overview
- [[specs/docs/packages/workflow-runtime/registry]] — WorkflowRegistry API
- [[specs/docs/packages/workflow-runtime/workflows]] — Workflow implementation
- [[specs/docs/packages/workflow-runtime/sagas]] — Saga implementation
