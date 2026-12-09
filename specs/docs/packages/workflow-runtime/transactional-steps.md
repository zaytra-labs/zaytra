---
tags:
  - dbos
  - workflow
  - transaction
  - node-postgres
  - drizzle
related:
  - dbos/index
  - dbos/workflows
  - service-runtime/transaction-manager
  - specs/docs/patterns/repository
---

# Transactional steps

`createTransactionalStep()` creates a service-local `@TransactionalStep()` decorator — the durable
database write boundary for DBOS workflows. It atomically commits the service's PostgreSQL writes
and the DBOS result checkpoint stored in `dbos.transaction_completion`.

## Contract

- Call a transactional step directly from a DBOS workflow body.
- Perform database work only. External APIs, brokers, S3, email and webhooks belong in separate
  `@SideEffectStep()` calls.
- Let errors escape the callback. Returning a failure value would commit the transaction and
  checkpoint it as success.
- Scripts called from a transactional step must rethrow unexpected database errors rather than
  convert them into user errors; otherwise an already aborted PostgreSQL transaction may be
  committed as a partial operation.
- A transactional step must return every value the workflow needs after commit, for example domain
  change hints. It must not mutate an accumulator passed in by the caller: on recovery DBOS returns
  the checkpointed result without executing the step body. Use
  `DurableStepResult<TResult, TChanges>` and rebuild workflow state only from returned step results.
- Do not wrap a transactional step in `DBOS.runStep()`.
- There are intentionally no JavaScript timeout, application retry, read-only or non-critical
  options.
- PostgreSQL serialization failures are retried by `@dbos-inc/drizzle-datasource` before a
  checkpoint is committed.

## Errors at the durable boundary

An exception that escapes `@TransactionalStep()` crosses the DBOS boundary and may be restored
without its original JavaScript prototype. Therefore a workflow must not determine the type of such
an error via `instanceof`, a forced type assertion (`as KernelError`) or manual reconstruction of a
class instance. These approaches depend on the serialization method and behave differently on the
first execution and on replay.

In application code, business errors are still expressed with the standard `KernelError`. After the
durable boundary, the workflow converts the caught value only via `toOperationError()` and works
with the serializable `OperationError` contract (`message`, `code`, `retryable`, `name`). Creating
service-specific classes, factories, string prefixes or JSON envelopes to carry an error across DBOS
is not allowed.

An exception must not be caught inside the transactional step callback and turned into a failure
result: a successful return from the callback means commit. The error must escape
`@TransactionalStep()` so that DBOS rolls back the writes and the error checkpoint; conversion to
`OperationError` is done only outside the transactional boundary.

```typescript
try {
  return await this.applyOperation(input);
} catch (error) {
  const operationError = toOperationError(error);
  // Building the public result uses only OperationError.
}
```

## Wiring

`DatabaseModule` provides a single `DBOS_DATASOURCE` for the transactional steps of all services and
embedded applications in one process. Nest creates the datasource before `DBOS.launch()`. It uses
the shared connection settings, the `dbos` schema, the name `zaytra-transactions` and a single limit
`DBOS_DATASOURCE_POOL_MAX = 20`. Separate per-service datasources and pools are not created.

A service receives the shared `DrizzleDataSource` via DI and passes it to its repository graph along
with the `TransactionManager`:

```typescript
const repository = await Repository.create({
  db: createDatabase(databaseClient),
  dbosDataSource: dataSource,
});
```

The transactional datasource pool belongs to `DatabaseModule` and is passed to `DrizzleDataSource`.
Errors on idle connections are logged by the `error` handler and do not terminate the process. Nest
closes the pool in the `onApplicationShutdown` phase, after `DBOS.shutdown()` completes in the
`onModuleDestroy` phase. Services do not close it themselves. The regular `DATABASE_CLIENT` pool and
the DBOS system pool have a separate lifecycle and connection budget. The shared datasource is
shared only within a process and connects to one database as one user; separate processes create
their own pools.

## Usage

```typescript
const TransactionalStep = createTransactionalStep({
  txManager: (self: DocumentWorkflow) =>
    self.kernel.repository.txManager,
  dataSource: (self: DocumentWorkflow) =>
    self.kernel.repository.dbosDataSource,
});

@TransactionalStep()
private async writeDocument(input: Input): Promise<Result> {
  return this.kernel.runScript(WriteDocumentScript, input);
}
```

Nested scripts and repositories decorated with `@Transactional()` use the same outer DBOS
transaction via `TransactionManager.runWithExistingTransaction()`.

## Cache tags

Tags recorded via `InvalidationScope.touch` in the step body are turned by the transaction manager,
before commit, into a version bump in `cache.tag_versions` and a `cache.tag_changes` log row in the
step transaction, together with the `dbos.transaction_completion` checkpoint. The decorator collects
the step rows (`TagChanges.capture`) and after commit calls `TagChanges.committed`: the versions
raise the process lease, and the `pg_notify` signal is sent in a separate transaction. There is no
Redis delivery and no waiting after commit. When a completed step is replayed, the body is not
executed, and processes receive the change from the log via `LISTEN/NOTIFY` and the tick.

`inTransactionalStep()` reports whether code is running in a step body. A script uses it to decide
whether to rethrow an error so that DBOS rolls back the transaction. Contract —
[[specs/docs/adrs/cache-tag-versions]].

## Database contract

The application database must be migrated before startup; its `dbos.transaction_completion` must
match DBOS SDK `4.27.6`. Creating the schema at runtime is not a deployment strategy.

Existing workflows and sagas are not converted automatically. Moving a write step to
`@TransactionalStep()` requires a separate review confirming that the callback contains no external
side effects.

## Retrying transient infrastructure errors

`retryDurableOperation()` is called from the workflow body around an operation with its own durable
boundary, for example a method with `@TransactionalStep()`, `@WorkflowStep()` or
`@SideEffectStep()`. Each retry attempt gets a new checkpoint; the successful result and the error
outcome are stored, and the pause between attempts is done via `DBOS.sleep()`. The transaction stays
outside `DBOS.runStep()`.

`retryCheckpointedOperation()` creates a single persisted boundary around a broker call. In the
local runtime the inner `DBOS.getResult` runs inside this boundary and does not consume an extra
parent step ID. Replay does not call the broker again for an already recorded attempt. This helper
must not wrap a transactional method; `retryDurableOperation()` is used for writes.

`isTransientOperationFailure()` recognizes an explicit `retryable`, transient connection errors,
PostgreSQL unavailability and storage backpressure, including a nested `cause`. An explicit
`retryable: false` takes precedence. If a third-party library wraps the exception, classification
must be done before conversion to `OperationError`, so that `cause` and infrastructure codes are not
lost.

Both helpers retry only transient errors, with no finite attempt limit, pausing up to 30 seconds.
Business errors and unclassified infrastructure errors escape the workflow. A helper does not
restart a child workflow that has already finished with an error and does not replace its recovery:
a terminally failed child is recovered by the standard workflow management mechanism.
