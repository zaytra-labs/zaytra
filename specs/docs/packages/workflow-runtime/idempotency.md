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

## Execution binding

Start commands through `ServiceBroker`. For `client`, `content` and `time-window`, the registry
binds the workflow name, caller service, deployment, organization, project and actor before hashing
the strategy-specific fields. Absent IDs are represented by `null` in the serialized tuple. The ID
uses the strategy prefix and the first 32 hexadecimal characters of the SHA-256 digest of that JSON
array. Use the runtime to calculate IDs.

Fields supplied by the caller must agree with the verified scope. An account operation binds the
actor and deployment without any organization or project. For a profile edit the resource is the
subject. For a new organization the resource is its slug. A new session for the same subject can
join the original command. Admission time, session ID, grant and transport metadata stay out of the
semantic identity.

## Client idempotency

Use `client` when an external caller supplies a key. The `v2:client` tuple adds the API key ID and
the client key to the execution binding.

```typescript
const handle = await broker.startWorkflow(
  "invoices.createInvoice",
  input,
  {
    source: "client",
    clientKey: idempotencyKey,
    organizationId: ctx.organizationId,
    apiKeyId: ctx.apiKey.id,
  },
  { adminContext: ctx.adminContext },
);
```

## Workflow idempotency

A child uses the established `v1:workflow` identity of its parent, step, optional organization,
fan-out ID and workflow name. Pass the original execution separately. The child receives a fresh
binding to its calling service. A fan-out needs a stable `callId` per item.

```typescript
await this.broker.startWorkflow(
  "quota.reserveItem",
  { documentId: item.documentId, quantity: item.quantity },
  {
    source: "workflow",
    workflowId: parentWorkflowId,
    stepId: "reserveItem",
    callId: item.documentId,
    organizationId,
  },
  { workflowContext: this.workflowExecution },
);
```

## Content idempotency

The `v2:content` tuple adds the resource ID, operation and canonical content hash. Use this for
repeatable operations where equal input always means the same work.

```typescript
await broker.runWorkflow(
  "documents.sync",
  input,
  {
    source: "content",
    resourceId: input.documentId,
    operation: "sync",
    content: input.document,
  },
  { adminContext: ctx.adminContext },
);
```

## Time-window idempotency

Use `time-window` when identical mutation content should reuse one workflow briefly. The
`v2:time-window` tuple adds the resource, operation, content hash, window size and request time
bucket. Use the timestamp assigned once at the transport boundary.

```typescript
await broker.runWorkflow(
  "documents.documentUpdate",
  input,
  {
    source: "time-window",
    resourceId: input.documentId,
    operation: "documentUpdate",
    content: input.operations,
    requestTimestamp: ctx.requestTimestamp,
    windowMs: 5_000,
  },
  { adminContext: ctx.adminContext },
);
```

The bucket supplies a candidate ID. Under a transaction-scoped PostgreSQL advisory lock the registry
looks up the semantic identity across bucket boundaries. The window starts with the first accepted
request and retries do not extend it. Concurrent replicas can join the same command even on opposite
sides of a bucket boundary. A completed command returns its recorded result. An interrupted command
reuses its original binding and resumes outstanding effects. A fresh command requires current
authority to write. Invalid timestamps, window sizes or missing content produce
`INVALID_TIME_WINDOW_IDEMPOTENCY_CONTEXT`.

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
| Admin aggregate mutation      | `time-window` | Identical edits share the five-second admission window     |
| Child workflow                | `workflow`    | The parent provides the context                            |
| Fan-out processing            | `workflow`    | A callId is used for each item                             |
| Event handler                 | `content`     | Event content determines uniqueness                        |
| Data import                   | `content`     | Same data = one operation                                  |
| Scheduled job                 | `content`     | Job parameters determine uniqueness                        |
| Debounced mutation            | `time-window` | Identical content reuses the workflow only within a window |

## Tenant isolation

The broker checks tenant targets against the verified user or service scope. It rejects a
conflicting deployment, actor, organization or project. For independent background work declare
`serviceAccess` and supply the target scope explicitly. A business payload, request ID or
caller-provided cache key cannot grant access to an existing result.

## Related documentation

- [[specs/docs/packages/workflow-runtime/index]] — Package overview
- [[specs/docs/packages/workflow-runtime/registry]] — WorkflowRegistry API
- [[specs/docs/packages/workflow-runtime/workflows]] — Workflow implementation
- [[specs/docs/packages/workflow-runtime/sagas]] — Saga implementation
