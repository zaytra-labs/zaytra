---
id: "5085"
type: shared
title: Shared durable workflow contract
includes:
  - spec: "hgc1"
    ref: "[[specs/canonical/shared/workflow-history]]"
  - spec: "qpc1"
    ref: "[[specs/canonical/shared/workflow-queue-control]]"
owners:
  - service-runtime
implementation:
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - packages/workflow-runtime/src/registry/CommandEffects.ts
  - packages/service-runtime/src/workflows/AggregateUpdateWorkflow.ts
  - packages/workflow-runtime/src/transaction/runTransactionalStep.ts
  - packages/workflow-runtime/src/transaction/transactionFailures.ts
  - packages/workflow-runtime/src/step/runStep.ts
  - packages/workflow-runtime/src/step/retryOperation.ts
  - packages/workflow-runtime/src/registry/CommandWindow.ts
  - packages/workflow-runtime/src/module/runtimeStorage.ts
  - packages/workflow-runtime/src/module/initializeWorkflowDatabase.ts
  - packages/workflow-runtime/src/core/types.ts
  - packages/service-config/src/declaration.ts
  - packages/service-runtime/src/broker/ServiceBroker.ts
  - packages/workflow-runtime/src/registry/WorkflowRegistry.ts
  - packages/workflow-runtime/src/idempotency/index.ts
related:
  - "[[specs/canonical/services/iam/workflow-user-set-admin]]"
  - "[[specs/docs/patterns/admin-aggregate-mutations]]"
  - "[[specs/docs/patterns/workflow-outcomes]]"
  - "[[specs/docs/packages/workflow-runtime/workflows]]"
  - "[[specs/docs/packages/workflow-runtime/transactional-steps]]"
tags:
  - workflow
  - dbos
  - replay
  - transaction
---

## Requirements

### BR-4b7b — A workflow is isolated as a unit of implementation

Each concrete workflow must reside in its own folder together with all scenarios used only by it and
a separate `dto` folder. Its immutable input, operations, plans, and results must belong to this
folder. A scenario or business-specific DTO of one workflow must not be used by another; shared
logic must be extracted into an explicitly named stateless domain service, policy, calculator, or
shared technical contract. Names of concrete contracts must reflect real domain entities rather than
use `aggregate` as the name of a business entity.

#### SC-4b7b — Checking the ownership boundary

The workflow file, its local scenarios, and DTOs are placed in one dedicated folder. Another
workflow does not import these scenarios or business-specific DTOs, and the contract names use the
terminology of the bounded context.

### BR-49d7 — A workflow has a single registered entry point

A concrete workflow must have exactly one entry point registered in the broker. A DBOS workflow must
declare it as a `run` method marked with `@Workflow` and be started through the service broker or
the registry, not by directly invoking a domain write from the transport boundary.

#### SC-49d7 — Starting a registered workflow

A caller starts a qualified workflow through the broker with valid input and context. The registry
finds the single entry point and returns a typed result without an alternative direct write path.

### BR-d4c6 — Workflow contracts are immutable and type-safe

The input, internal operations, execution plan, stored step results, and final result must be
immutable. Step and scenario contracts must be typed without the unsafe cast `unknown as T`. A value
needed after a durable boundary must be returned in the step result.

#### SC-d4c6 — Restoring a typed result

A workflow resumes after a completed step and receives the stored immutable result of the expected
type. Further execution does not depend on mutations of an object previously passed into the step.

### BR-9225 — A workflow is responsible only for orchestration

The workflow body must define the order of durable steps, branching, and result assembly, but must
not contain the full domain implementation of the operations. Validation, computation, reads, and
writes must be performed by typed scenarios or stateless services passed through explicit dependency
injection. Operation dispatch must be exhaustive, and an unknown operation must end with an explicit
domain error before an incompatible write.

#### SC-9225 — Unknown operation

A workflow receives an operation without a supported handler. Execution ends with an explicit error
before a database write or an external side effect and does not choose a fallback handler.

### BR-9774 — The workflow body is safe to re-execute

The order, branching, and arguments of durable steps must depend only on the stored input and step
results. ID generation, reading the time, random and other non-deterministic actions must be
performed inside a durable step. Re-executing the body must not duplicate already stored writes,
child invocations, or external side effects.

#### SC-9774 — Resuming after a failure

The process crashes after several steps have been committed. On re-execution, completed steps return
the stored results, the unfinished step continues execution, and previously committed writes and
side effects are not performed again.

### BR-9d28 — Data access goes through a scenario and a restored context

A workflow must not access a repository directly, including for preliminary checks and read-only
operations. Each local database step must invoke a scenario owned by the workflow through the
service core and restore the subject and resource scope from the verified execution context.
Instance work must remain independent of tenant selection. An organization scope must name its
organization and may name a project belonging to it. Untrusted input must never add a subject,
organization or project to the restored context.

#### SC-9d28 — Tenant context after recovery

A workflow resumes without the original transport request. The local scenario receives the stored
context, restores the same organization and project scope, and does not access data of another
tenant.

#### SC-m0d1 — Account and service contexts survive a restart

An account workflow resumes without an HTTP request. Its scripts use the deployment and original
user without a tenant. A service-only workflow in the same process restores its own scope without
inheriting the user's session or treating business data as authorization.

### BR-af4d — A write is atomic with a durable checkpoint

Every database write must be performed only in a service-local `@TransactionalStep()`. The step must
atomically commit the domain writes and the DBOS completion checkpoint, reuse the current
transaction in nested scenarios and repositories, and must not be wrapped in `DBOS.runStep()`. A
database write in a regular `@WorkflowStep()` is not allowed.

#### SC-af4d — Failure at the transaction boundary

The process crashes during a transactional step. After recovery, either a full commit of the domain
writes together with the checkpoint or a full rollback is observed; there is no partially stored
state without the corresponding checkpoint.

### BR-f62b — State after a step is restored only from the result

A transactional or regular durable step must return all data needed after its boundary, including
information about domain changes and audit facts. A step must not pass its result by mutating the
caller's accumulator. A workflow must assemble the final state only from stored results.

#### SC-f62b — Re-execution skips a completed step

A completed step does not run its body and returns the stored result. The workflow restores the same
outcome and event facts without depending on in-memory mutations from the first execution.

### BR-9cf7 — An error is not committed as a successful checkpoint

An infrastructure exception and an unexpected database error must propagate out of the durable step.
They must not be converted into a successful result or `userErrors` if the transaction might have
been aborted. A business error may be returned as a typed result only before a write or after the
full successful completion of a consistent transactional operation.

#### SC-9cf7 — Database operation error

The repository reports an unexpected error after a transactional operation has started. The
exception propagates out of the step, the transaction and checkpoint are rolled back, and the
configured durable retry does not receive a partial result.

### BR-fe92 — External side effects are separate from the local commit

Broker, HTTP, storage, email, webhook calls, and other direct external side effects must be
performed in a separate `@SideEffectStep()` only after the required local transactional commit. The
step must have suitable retry and timeout settings and a stable idempotent identity when the target
system supports it. An external side effect inside a `@TransactionalStep()` is not allowed. A
required prerequisite receipt must be acquired in a separate durable step before the mutation. A
timeout waiting for the receipt must not be interpreted as a refusal by the remote service.

#### SC-fe92 — Delivery after commit

A workflow commits local state and crashes before external delivery. On re-execution, the local
transaction is not repeated, and the side effect step resumes delivery with the same identity.

### BR-c4f8 — Compensation preserves the durable boundary of the original step

A workflow may declare automatic compensation of a completed step with a method named
`compensate<StepName>`. On a subsequent error, the declared compensations must run in the reverse
order of step completion with the original arguments, after which the workflow must store the
original error as the result of the failed execution. Compensation of a regular step or an external
side effect must be a separate durable DBOS step. Compensation of a transactional step must itself
be marked with `@TransactionalStep()` and atomically commit local writes together with its own
checkpoint; running such a compensation inside `DBOS.runStep()` is not allowed.

#### SC-r7m2 — Reverse order of mixed compensations

A workflow successfully completes a transactional step and the following external side effect step,
after which a later step fails. First the durable compensation of the external effect runs, then the
transactional compensation of the local write, and each uses the original arguments and its own
valid commit boundary.

#### SC-h8q5 — The transactional boundary of a compensation is missing

A transactional step declares a compensation method without `@TransactionalStep()`. The workflow
does not run this method as a regular step, reports compensation exhaustion or misconfiguration, and
does not create a local write outside an atomic DBOS transaction.

### BR-6a61 — A child workflow is started deterministically

The method that starts a child workflow or saga must be marked with the declarative decorator
`@ChildWorkflowStep()` and called directly from the parent body after the required commits. It must
use the parent ID and stable `stepId` and `callId`. Starting a child workflow from
`@WorkflowStep()`, `@SideEffectStep()`, or `@TransactionalStep()` is not allowed.

#### SC-6a61 — Restarting a child workflow

The parent resumes at a child workflow invocation. The repeat uses the same identity derived from
the parent and joins the existing execution if it is active. If the child execution has already
completed and its history has been deleted, the child workflow runs again, and its domain
idempotency per BR-b529 rules out duplicate effects.

### BR-a7a0 — Invariants are checked before incompatible writes

A workflow must complete authorization, tenant ownership checks, and cross-checks of dependent
operations before the first incompatible write. One public operation or an explicitly dependent
group must have a single transactional boundary. An error after the first write must roll back this
boundary, and partial application may exist only between independent operations declared in advance.

#### SC-a7a0 — Error in a dependent operation

A preliminary check detects an invariant violation between dependent operations. None of them
changes the database. An error inside the shared transactional boundary rolls back all writes of the
group and does not return a successful result.

### BR-f8d3 — A denied command is reported as FORBIDDEN

When the policy of a command denies an authenticated caller, the Admin API must answer with the
error code `FORBIDDEN` and a message that names the denied resource and action. A denial must not
reach the client as an internal server error, and the command must not start any effect. If the
policy reports a missing subject or missing workflow authorization context, the API must preserve
`UNAUTHENTICATED`. These codes must survive nested resolver errors. An ordinary unhandled execution
failure must retain the code `INTERNAL_SERVER_ERROR`.

#### SC-f8d3 — A viewer starts a write command

A project viewer calls a mutation whose workflow requires write access to a project resource. The
response carries an error with the code `FORBIDDEN` whose message names the resource and the action.
The workflow is not started and no data changes.

#### SC-f8d4 — A policy requires a subject

An operation reaches a policy without an authenticated subject. The policy reports `UNAUTHENTICATED`
and the GraphQL response carries the same code.

#### SC-f8d5 — A storage failure is not a permission denial

A resolver encounters an unexpected storage failure. The GraphQL error has the code
`INTERNAL_SERVER_ERROR`.

### BR-b529 — The idempotent identity is stable and semantic

Caller keys must bind caller, operation, instance and target before resolving defaults. Different
input must produce IDEMPOTENCY_CONFLICT even during execution.

A workflow must be started with an idempotency strategy matching the caller and the command
semantics. The identity must bind the deployment, applicable organization and project, verified
actor and stable semantic target. An instance command must work without a tenant ID. A change to the
request ID, session, grant deadline or admission time must not split a semantic retry. A duplicate
command, while its execution is active, must join it. The history of a completed execution can be
deleted per BR-wfr5. A repeated start after deletion can re-enter the workflow without becoming a
new business command. A command with writes or external side effects must have its own domain
idempotency constraint: a receipt or unique key in the service table, an aggregate state check, or a
provider idempotency key derived from the command identity. This constraint makes the repeat a no-op
and returns the outcome of the first execution from the domain record. The request hash, if needed
for a key conflict, is stored in the same record.

#### SC-b529 — Redelivery of a command

One semantic command is delivered again with the same idempotency context. A repeat during execution
joins it. A repeat after completion and history deletion executes the command again, the domain
constraint returns the outcome of the first execution, and writes, child workflows, and external
side effects exist as a single instance.

#### SC-m0d2 — A renewed credential does not split a command

The same actor repeats an edit within five seconds using a renewed credential on another replica.
Both requests resolve to the original command and its original authorization. Another actor or
deployment receives a different identity.

### BR-tw01 — Recoverable admission survives workflow history cleanup

A recoverable window must reject a caller-selected execution ID. Authorization of a fresh command
must run outside the reservation transaction. A reservation alone cannot waive authorization. Only
the API owner may reconcile a missing start acknowledgement against a matching durable domain
record. It must verify the application, service, operation, scope, initiator, command and input
hash. An active or operator-cancelled attempt in any retained generation must block recovery.
Exhausted automatic attempts permit owner settlement of recorded effects.

A declaration accepting client keys must retain the verified actor, scope, command and normalized
input hash for owner recovery. A key must select the same reservation independently of time. A new
command must pass current authorization. An authenticated repeat of an accepted command must use the
original binding without applying a new write after loss of access.

For `time-window` commands the registry must select a single identity before enqueueing, including
for concurrent starts and adjacent time intervals. It must retain the chosen identity and first
accepted request time independently of execution history for the window. Matching requests less than
one window from that first timestamp must use the same identity. A repeat must not extend the
window. A fresh request at or beyond expiry must receive a new identity and undergo current checks.
Delivery of an already identified command must retain its identity even after expiry. Resolution
must not depend on a second key computed by the domain or a client revision. This guarantee must
survive premature history loss. It must preserve the minimum retention period for normal cleanup
under BR-wfr5.

#### SC-tw15 — A client key survives a new session

The same principal retries an accepted command from a renewed session on another replica after
workflow history expires. The original verified binding remains available. Changing the input with
this key conflicts. Another actor or organization has an independent identity.

#### SC-tw11 — A retry crosses the interval boundary after forced history loss

With a 5,000 millisecond window the registry accepts a request at 4,900 milliseconds. The workflow
completes and its execution history is forcibly removed before the 5,100 millisecond retry. Normal
retention cleanup would keep that history for at least one minute under BR-wfr5.

The retry at 5,100 uses the first identity. A fresh request at 9,900 uses a second identity. Later
redelivery of the original command still uses the first identity. Its domain outcome follows
BR-b529. Waiting on its missing execution follows BR-r9w4.

#### SC-tw12 — Two matching requests arrive together

Two processes submit the same semantic request within the window while the first execution remains
active. They join one execution and create one queue entry. A matching request made just before
expiry does not extend the window.

#### SC-tw13 — A later request acquires the admission lock first

The first reservation occurs at 5,100 milliseconds. A delayed request stamped 4,900 joins it without
moving expiry from 10,100. An earlier request outside all retained windows fails before execution. A
missing start acknowledgement preserves the reservation. A mismatch of source, scope or request hash
cannot join it or inspect an execution.

#### SC-tw14 — Admission acknowledgement is lost

The worker commits a command, but acknowledgement of its start is lost. After the window and
execution history expire, an unrelated receipt leaves the reservation unchanged. The original owner
confirms the matching receipt, completes its outstanding effect and preserves the original expiry. A
new request cannot claim that command.

### BR-f5e7 — Retrying an event after an error executes a new attempt of the same command

A command that the caller repeats with the same content, for example an event handler waiting for a
result, must be started with the `onFailed: "restart"` policy of the `content` or `time-window`
idempotency context. Such a command must be internally idempotent per BR-b529: an inbox by event ID,
operation keys, or converging state writes. If the execution of its identity ended with an `ERROR`
or `MAX_RECOVERY_ATTEMPTS_EXCEEDED` error, the repeat must execute the next generation of an attempt
of the same command with a deterministically derived identity rather than return the stored error. A
repeat with an active generation must join it, and with a successful one must get its result while
the generation history is retained per BR-wfr5; after it is deleted, the repeat executes the command
again, and only domain idempotency per BR-b529 protects against a double effect. A cancelled
execution must not be restarted, because cancellation is an operator decision. The request hash must
be checked for every generation. The number of generations must be limited, 25 by default; after the
limit is exhausted, the repeat must end with the final error `WORKFLOW_RESTART_BUDGET_EXHAUSTED`.
Generation lookup, the generation limit, the hash check, and the ban on restarting a cancelled
execution apply while the generation rows are retained; after they are deleted, the repeat starts
from the first generation, so the restart limit and the operator's cancellation decision, if they
must survive deletion, are recorded in the command's domain record. Mutation API commands must by
default return the stored error while the execution is retained; after the history is deleted, the
repeat executes the command again per BR-b529. A child workflow must preserve a deterministic
identity per BR-6a61.

#### SC-f5e7 — A projection is retried after an error and succeeds

An event is delivered before the entity it updates is committed, and the first projection fails with
a `NOT_FOUND` error. After the entity is committed, redelivery of the same event executes a new
projection attempt, applies the event once, and completes successfully. The next redelivery joins
the active attempt, and after it completes executes the projection again; the inbox by event ID
responds "no changes", and the entity does not change.

#### SC-n0v1 — The generation limit is exhausted

While the generation history is retained: a command with a restart policy failed in all allowed
attempt generations. The next repeat does not start a new execution and gets the final error
`WORKFLOW_RESTART_BUDGET_EXHAUSTED`. The stored attempts remain available for diagnostics.

#### SC-y8s5 — A workflow cancelled by an operator is not restarted

While the history of the cancelled execution is retained: an operator cancelled the execution of a
command with a restart policy. Redelivery of the same event gets the cancelled execution and does
not start a new attempt generation.

### BR-3b69 — Events and delivery follow the commit

If a workflow publishes a lifecycle event or an integration event, publishing must be durable and
start only after the state has been successfully committed. The event identity must be derived from
the parent workflow and a stable call site. No change, a preliminary check error, and a fully failed
execution must not publish an event.

#### SC-3b69 — Failure before an event is published

The domain transaction completed successfully, but the process stops before publishing the event.
Re-execution restores the stored change facts and publishes exactly one event after the commit,
without re-reading the changed state.

### BR-06ab — A code change preserves the meaning of checkpoints

A workflow change must not change the order, semantic identity, arguments, or meaning of already
stored durable steps without an explicit versioned migration strategy. A new version must safely
re-execute a previously started execution or use a separate versioned identity.

#### SC-06ab — Re-executing an old version

A workflow started before an application update resumes after the new version is deployed. Each
stored checkpoint is interpreted with its previous meaning, and the execution neither repeats a
write nor skips a mandatory next step.

### BR-e3f3 — The durable identity is available for diagnostics

The workflow ID, the step identity, the tenant, and the ID of the main domain resource must be
available in logs and traces without including secrets or non-permitted PII. Diagnostics must
distinguish re-execution, a retry attempt, and a new semantic execution.

#### SC-e3f3 — Diagnosing a re-execution

An operator uses logs or traces to link the parent workflow, a specific step, the tenant, and the
domain resource. Sensitive input is not revealed in the process.

### BR-q7n2 — The execution mode matches the nature of the command

Regular commands, including entity creation, must be executed directly through DBOS in the service's
API runtime without an application queue. They must preserve the durable identity, checkpoints,
authorization, and recovery. Updating and deleting an existing root aggregate of all services must
use the shared queue `aggregate_mutations`. The partition key must take into account the service,
the tenant scope, and the type and ID of the root aggregate, and must be the same for updating and
deleting one object. The caller of the command must pass this key when it starts the workflow; a
workflow declared on the shared aggregate queue with its own partition scope must stop the startup
with an error that names the workflow and the explicit key. Bulk operations, imports, and heavy
projections must be executed through background queues by assigned workers.

#### SC-v5r8 — Routing create, update, and delete

A service declares commands to create, update, and delete an entity. Creation is started in the API
runtime through DBOS without an application queue and does not require an available worker. Update
and delete go to the shared aggregate queue with a single partition key for the entity and are
executed sequentially.

#### SC-v5r9 — A partition scope on the aggregate queue

A service declares its update workflow on the shared aggregate queue with the partition scope
`project`. The runtime does not start, and the error names the workflow and says that the caller
must pass the queue partition key when it starts the workflow. A generated service reports this
error during generation with the location of the declaration.

#### SC-v5r7 — A partition scope on a queue that accepts no caller key

A service declares a workflow with a project partition scope on a queue that uses the command name
as its key or has no partitions. Startup fails. The error names the workflow and queue, explains how
the queue handles keys, and tells the caller to remove the scope and omit the key.

#### SC-t2d6 — Waiting for a direct child command

A parent starts and waits for a regular child command through the API owner of its service. The
child command is executed directly through DBOS and does not require a command queue slot. On a
repeated invocation with the same identity, while the execution is active or its history is still
retained, the stored result is returned without repeating completed steps.

#### SC-a8m4 — Isolating aggregates of different services

Two services change entities with the same local type and ID in one project. Their operations go to
different partitions of the shared aggregate queue and may run in parallel. Updating and deleting
one aggregate within one service use one partition and are not executed concurrently. Changing a
child entity within a root mutation uses the partition of its root.

### BR-q7n4 — Independent long-running operations are separated by entity

Notification delivery, file deletion, and file download by URL must allow parallel execution for
independent entities of one tenant. Two starts of the same type for one entity must be executed
sequentially. Waiting for a child operation must not occupy its partition.

#### SC-q7n4 — Waiting for one download does not block another

In one organization, the first file download by URL is waiting for a response from an external
source. A second download of another file may start before the first completes; restarting the same
download waits for the first.

#### SC-r2v8 — Provider retries do not block other deliveries

A notification delivery to one provider is waiting for a retry. Another delivery or another provider
of the same delivery may run concurrently. Repeated starts for one pair of delivery and provider are
executed sequentially; projects are isolated from each other.

#### SC-c9k6 — Long-running operations on different entities run independently

In one organization, different files are deleted and deliveries of different notifications are
executed. A start of the same type for another entity does not wait for the first to complete, while
the same entity keeps sequential order.

### BR-wed1 — An error preserves structured data on replay

A durable step must store the error code, the retryable flag, and structured error details.
Restoring the step must not change the caller's decision about a retry, manual resolution, or an
undetermined effect of the invocation.

A wrapped database or connection error, including a failure during commit, must retain its
classification without storing SQL, parameters or driver causes in the transaction error, the
transaction step or the recorded retry decision. The workflow must receive the same database error
live and on replay. A transaction that loses its connection without an error code must be classified
as a connection failure. An explicit decision to stop retrying must take precedence over a transient
cause.

#### SC-wed2 — A worker stops before recording its retry decision

A transaction records a connection failure. The worker stops before recording whether to retry. On
replay the caller still sees the connection error code and retries. A recorded lock timeout remains
distinguishable from a connection failure. A deferred constraint fails at commit. A restart from
either the datasource checkpoint or the workflow step preserves its SQLSTATE without repeating the
write. No record contains the failed statement or the trigger body.

#### SC-wed1 — A configuration error restored from history

A provider returned a descriptor requiring a configuration fix. After the step is stored and
replayed, the monitor receives the same descriptor, continues observing, and does not treat the
error as a program defect.

### BR-r9w4 — The result of a completed workflow is not read from the DBOS history

Waiting for the result of an accepted workflow must end with the `WORKFLOW_RESULT_UNAVAILABLE` error
if its record is no longer in the DBOS history, rather than continue polling without a deadline;
this applies to local waiting, waiting through the broker, and reading the result by ID. The DBOS
status may be read only for the question "is the workflow running now"; the absence of a record
means "not running". An outcome that anyone needs after completion must be written by the workflow
to a domain table as its last step, and readers must take it from there. The behavior must not
depend on the configured history retention period. The request hash check after start is skipped if
the accepted record has already been deleted; an existing record with a different hash is still
rejected. Starting a child workflow through the broker from the workflow body without waiting for
the result must be recorded by a durable step, so that recovery of the parent does not accept the
child again once its history has been deleted.

#### SC-r9w4 — History deleted before the result is read

A command is accepted through a queue, completes, and its record is immediately deleted from the
DBOS history. A waiting caller gets the `WORKFLOW_RESULT_UNAVAILABLE` error instead of waiting until
the request deadline expires. A result request with the same ID through the broker of another
runtime returns the same error. A repeated start with the same ID does not fail on the hash check
because of the missing record.

#### SC-r9w5 — Recovering the parent after the child's history is deleted

A workflow enqueues a child command and continues working. The child command completes, its history
is deleted, and then the parent's executor crashes. The recovered parent gets the child's identifier
from its step and does not start the child command again.

### BR-q4m0 — A scheduled task runs at most once per period bucket

When tenant admission applies, a skipped occurrence must be consumed separately from an accepted
run. Lifting a hold must never replay it or allow a second run in its bucket.

A service's scheduled task must claim a bucket before starting the workflow: the task name, the
scope (`global` or an identifier), and the start of the UTC period. The bucket's workflow is started
only by the scheduler whose attempt to claim the bucket succeeded, with an identity derived from the
bucket and the attempt number. A bucket that is claimed by an active lease or completed must not be
started again, neither by a repeated tick, nor by another scheduler instance, nor after a process
restart, including after the DBOS history is deleted; the start decision must not rely on the DBOS
status, history, or result. As its last step, the workflow must mark the bucket of its attempt as
completed. If the start is not confirmed, the lease must be released so that the next tick repeats
the start with the same identity. An attempt that is not marked completed before the lease ends must
be replaced by the next attempt with a new identity. The lease must be longer than one pass of the
task. Bucket marks older than 14 days are deleted. The mechanism is equally available to built-in
Nest services and to services on `defineService`.

#### SC-q4m1 — Two schedulers in one bucket

Two scheduler instances process the tick of one hourly bucket at the same time. Only one of them
claims the bucket, and the workflow is started once.

#### SC-q4m2 — A completed bucket after history deletion

The workflow of the 10:00 bucket completed, marked it as completed, and its DBOS history was
deleted. A repeated tick of the same bucket after a process restart finds it completed and starts
nothing.

#### SC-q4m3 — The start is not confirmed

A scheduler claimed a bucket, but the workflow start failed or the broker response was lost. The
next tick in the same bucket claims it with the same attempt and repeats the start with the previous
identity; if the broker managed to accept the first start, the repeat joins it.

#### SC-q4m4 — An attempt did not finish

The bucket's workflow failed and did not mark the bucket as completed. After the lease ends, the
next tick in the same bucket starts a new attempt with a new identity; a late mark from the old
attempt does not close the bucket.

### BR-dw8c — Service command results survive workflow history cleanup

For a purged target, only after all mandatory cleanup and publication receipts are durable, services
must replace command payloads and contact details with the scoped identity, digest and minimal
terminal outcome. A repeat must detect conflicts and must never recreate the resource or schedule
new work. Immutable version receipts for technical profiles must remain available.

Keyed receipts must retain the digest, resolved identifiers and effect identities beyond workflow
cleanup. Reauthorized replay must resume only incomplete effects.

A participating service must serialize writes by command ID, bind every position to the same request
hash and store its result with the domain mutation in the same service transaction. A repeated
position must reuse the committed result. An acknowledged effect is skipped. Receivers must
deduplicate a repeated delivery after acknowledgement loss. Organization updates retain their
dedicated outcome and Media reconciliation protocol.

#### SC-dw8c — A worker loses the commit response

A new worker repeats a committed position with the original identity. It reuses the result and
resumes pending effects. A different request hash under that ID is rejected even at a new position.
