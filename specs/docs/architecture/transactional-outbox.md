---
tags:
  - architecture
  - transactional-outbox
  - dbos
  - workflow
  - saga
  - broker
related:
  - specs/docs/adrs/decisions
  - specs/docs/packages/workflow-runtime/workflows
  - specs/docs/packages/workflow-runtime/sagas
  - specs/docs/packages/workflow-runtime/transactional-steps
  - specs/docs/packages/service-runtime/service-broker
  - specs/docs/adrs/cache-tag-versions
---

# Transactional Outbox

## Decision

In Zaytra, `transactional_outbox` is a durable DBOS workflow, not a service-owned database table and
not a polling publisher.

The pattern is implemented through `ServiceBroker`:

- define the durable operation with `@Workflow` or `@Saga`;
- start it with `broker.runWorkflow()` or `broker.runSaga()`;
- put each atomic database mutation into a `@TransactionalStep()` called directly from the body of
  the workflow or saga;
- perform broker calls and other external side effects only after the transactional step has
  committed, in separate `@SideEffectStep()` or `@SagaStep()` calls.

DBOS persists workflow progress and the results of completed steps. This durable state replaces a
custom outbox queue and allows execution to resume after a failure without repeating a completed
atomic step.

## Atomicity boundary

`@TransactionalStep()` is the atomic database write boundary inside a durable workflow. It commits
the service's PostgreSQL changes together with the DBOS completion checkpoint in
`dbos.transaction_completion`.

`@TransactionalStep()`:

- may contain only database work;
- must let errors propagate so that a failed operation is not committed as successful;
- must not call the broker, an external API, S3, email, webhooks, or any other non-database system;
- must not be wrapped in `DBOS.runStep()`.

External delivery is performed by a subsequent durable step. The workflow order guarantees that
delivery cannot start before the local transaction is committed.

```typescript
@Workflow("publishInvoiceCreated")
async run(input: Input): Promise<void> {
  const event = await this.commitInvoiceCreated(input);
  await this.deliverInvoiceCreated(event);
}

@TransactionalStep({
  txManager: (self: InvoiceWorkflow) => self.repository.txManager,
  dataSource: (self: InvoiceWorkflow) =>
    self.repository.dbosDataSource,
})
private async commitInvoiceCreated(input: Input): Promise<InvoiceCreated> {
  return this.repository.createInvoiceAndEvent(input);
}

@SideEffectStep()
private async deliverInvoiceCreated(event: InvoiceCreated): Promise<void> {
  await this.broker.call("events.publish", event);
}
```

Use `@Saga` when a durable operation touches several systems and completed steps require
compensation. Its database mutations use the same `@TransactionalStep()` boundary.

## Prohibited implementations

Services must not create or maintain their own outbox infrastructure, including:

- `outbox`, `outbox_events`, `outbox_messages`, `publish_queue`, or equivalent tables;
- service-local delivery status, retry, lease, or attempt tables whose purpose is to implement an
  outbox;
- polling publishers, cron jobs, or workers that drain such tables;
- a database transaction that writes a domain change and a custom outbox row.

Do not add a custom outbox table even if the service already owns an event project. An append-only
domain event store is a domain storage model; it must not simultaneously become a delivery queue.
DBOS is responsible for durable orchestration and delivery state.

DBOS system tables, including `dbos.transaction_completion`, are mandatory runtime infrastructure
and are not service outbox tables.

### Exception: cache tag change log

The only exception to the prohibition is the platform `cache` schema: the tag versions
`cache.tag_versions` and the change log `cache.tag_changes` ([[specs/docs/adrs/cache-tag-versions]],
ADR-022). Design:

- there is one set of tables for the whole business database, owned by the platform rather than a
  service; the schema is created by `zaytra db migrate`;
- the version bump and the log row are written only by `TransactionManager`, with a single statement
  of the log writer (`drizzleTagChangeWriter`) inside the changing transaction, on both paths (`run`
  and `runWithExistingTransaction`). Services do not access the tables directly; they call
  `InvalidationScope.touch`;
- there is no post-commit delivery: the editing process raises its own version lease and sends an
  empty `pg_notify('cache_tag_changes')` in a separate transaction, and each process with a cache
  reads the log itself on `LISTEN/NOTIFY` and on a tick. A process with the `scheduler` role cleans
  up old rows.

The exception applies only to cache invalidation. It does not extend to domain events, broker calls,
webhooks, or any other deliveries: the rules of this document apply to them.

## Review checklist

Before approving an operation described as a transactional outbox, verify that:

1. The entry point is a `@Workflow` or `@Saga` registered in the broker.
2. Every atomic mutation of the service database is a `@TransactionalStep()`.
3. No external side effects are performed inside `@TransactionalStep()`.
4. Delivery is performed only in the next durable step after the transaction commits.
5. The service does not add its own outbox table, queue poller, or delivery state subsystem. Cache
   tags are written through `InvalidationScope.touch`, not into a custom table (see the exception
   above).

## See also

- [[specs/docs/packages/workflow-runtime/workflows]] — durable workflow rules
- [[specs/docs/packages/workflow-runtime/sagas]] — compensation of distributed operations
- [[specs/docs/packages/workflow-runtime/transactional-steps]] — atomic database write contract
- [[specs/docs/packages/service-runtime/service-broker]] — workflow and saga entry point in the
  broker
- [[specs/docs/adrs/decisions]] — DBOS and decisions on service state and audit
- [[specs/docs/adrs/cache-tag-versions]] — exception for the cache tag change log
