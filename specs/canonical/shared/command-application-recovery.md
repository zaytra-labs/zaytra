---
id: "cmr1"
type: shared
title: Command application result and recovery of mandatory effects
owners:
  - service-runtime
  - dbos
related:
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/shared/durable-workflow]]"
implementation:
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - packages/workflow-runtime/src/registry/CommandEffects.ts
  - packages/workflow-runtime/src/registry/CommandWindow.ts
  - packages/workflow-runtime/src/registry/WorkflowRegistry.ts
---

## Requirements

### BR-cm01 — The fact of application is stored together with the change

The owner of a mutating command must store an immutable result of each atomic group in the same
transaction as the domain changes. The result identifies the instance, any applicable organization
and project, the original command, group, operation positions, created identifiers, author and
actual changes. An applied group must not be executed again after a lost response. A completed
operation that did not change data must have `changed: false` and also must not be executed again.

#### SC-cm01 — The response is lost after commit

A command created a document and its sections, and then the response was lost. An authorized read of
the result returns the original identifiers and positions. Fetching the result again does not create
the document or the sections.

#### SC-cm02 — Completed with no changes

A command set a value that was already present. The result contains `changed: false`; subsequent
recovery does not assign this value again and does not create a change event.

### BR-cm02 — An unknown outcome forbids a new write

The read contract must distinguish `applied`, `not_applied`, and `unknown`. A missing result, an
unavailable runtime, a command still running, or a lost response do not prove that no write
happened. `not_applied` is allowed only after a confirmed rollback and after a late write of the
original invocation has been ruled out. An unknown outcome forbids a new mutating command for the
same action.

#### SC-cm03 — The result is temporarily unavailable

A child command has been accepted, but its state and result are unavailable. The action gets an
unknown outcome, the artifacts are preserved, and no new write command is sent.

### BR-cm03 — Recovery completes the effects of the original write

Holds and a deletion cutoff must preserve mandatory effects of committed commands. Purge must
wait for completion before replacing receipts with minimal terminal outcomes. A matching retry
must not recreate the target or republish a completed effect.

An error after commit must not turn an applied group into a non-applied one. A separate registered
owner process must complete only the mandatory effects of stored groups, using the original event
and consumer identities. Re-reading the result is not considered recovery by itself. Delivery
remains the responsibility of DBOS; the results table must not serve as a queue, store delivery
jobs, or manage retries.

A command admitted under a stable client key must retain a recoverable binding to its original actor
and scope. Losing the response after one of several publications must not acknowledge the entire
group. Retrying must use the recorded application time and original recipients.

#### SC-cm04 — Terminal publishing failure

The domain write completed, and publishing ended with a terminal error. Recovery publishes the
original fact once, without repeating the write and preserving the created identifiers.

#### SC-cm05 — Failure after the event is stored and in a handler

The event is stored, but the response is lost or a handler ended with a terminal error. Recovery
uses the previous event and handler identity. One event entry appears in the history, and the
mandatory consumers complete its processing.

### BR-cm04 — Application and publishing have separate orderings

Every group that changed data must get `appliedAt` and `applicationSequence` in the write
transaction under a shared lock on the domain subject within the organization and project. All
competing commands for the subject take part in this ordering. No-change results do not get a change
number. Events keeps its own publishing time and sequence. Historical consumers preserve both
orderings, the original positions, and the original author.

#### SC-cm06 — Late publishing after the next command

Command A changed a document and crashed before publishing. Command B changed the same document and
was published. After A is recovered, the history contains both facts with the application order A, B
and the publishing order B, A. The recovery time does not replace the application time of A.

### BR-cm05 — Projections are reconciled with the current state

Current-state consumers must process a late event by reading the up-to-date canonical state under
their own serialization. A historical change and an outdated snapshot stored before the failure must
not replace a newer projection state or media references.

#### SC-cm07 — Recovering an old event does not undo a newer write

After A and B are applied, event A is recovered. Projections and media references reflect B. If B
deleted the document, the late creation event of A does not restore the deleted projection.

### BR-cm06 — Recovery is authorized separately from the original command

Result reads and recovery must check the instance, any applicable tenant, the command's binding to
the action and actor, and the initiator's current permissions. Another active administrator of the
same project with the required permissions may recover the effects of an author who was deleted or
lost permissions. The original author, the command input, and the effect identities are immutable. A
recovery request stores its own initiator and result. Permission to recover does not permit new
domain writes on behalf of the former author.

#### SC-cm08 — Recovery by another administrator

Author A is deleted after the command is committed. Administrator B with current permissions
recovers its effects. The event and the change history keep author A, and the recovery history
contains B.

#### SC-cm09 — Refusal for an unauthorized initiator

An initiator from another project or without write permissions requests the result or recovery. The
request gets `FORBIDDEN`, the original job is not changed, and no effects are started.

#### SC-m0c1 — Recovery of an instance command

An account command commits before its mandatory effect is acknowledged. A retry in the same instance
reuses the original result, author and effect identities and completes only outstanding work. A
different instance or an unrelated actor cannot use that receipt.

### BR-cm07 — Concurrent recovery does not duplicate effects

Recovery must be serialized by the original command and rule out parallel continuation of the same
effects by the original process. Unfinished and ambiguous child invocations must be resolved before
a new mutating invocation. Cancellation and preemption do not undo the effects of a completed
commit. Results and required artifacts are kept until recovery is resolved.

#### SC-cm10 — Two recovery requests

Two authorized administrators recover the same command at the same time. Mandatory effects complete
once with the original identities; neither request repeats the domain write.
