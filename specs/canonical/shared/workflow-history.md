---
id: "hgc1"
type: shared
title: DBOS history retention
owners:
  - service-runtime
implementation:
  - services/bootstrap/src/history/historyRetention.ts
  - packages/workflow-runtime/src/module/historyRetention.ts
  - packages/workflow-runtime/src/module/historyStorage.ts
---

## Requirements

### BR-wfr5 — Consistent bounded retention

The scheduler must clean completed history of applications configured for this stack in the
configured DBOS schema. The retention window must start at completion and last at least one minute.
Unfinished runs and applications outside this configuration must be protected. A retained executor
must never start cleanup, even when its runtime includes the scheduler role.

The behavior of services must not depend on the chosen period: an outcome needed after completion is
stored in the domain table according to BR-r9w4. After the history is deleted, the guarantee of
retrieving the result again by the previous ID ends. Business commands must use new IDs for new
executions and their own domain idempotency constraints; deleting DBOS checkpoints does not change
business data. No separate copy of the history is created.

#### SC-wfr9 — Default policy

Without explicit settings the scheduler uses one hour and batches of 500. The settings
`workflows.history_retention_seconds` and `workflows.history_retention_batch_size` override these
defaults.

#### SC-gcp8 — Retained executor with an older policy

An active scheduler keeps completed history for thirty days. An executor retained for the previous
version starts with a one-hour policy and a scheduler assignment. It leaves two-hour-old history and
its checkpoints intact.

#### SC-wfra — Batched cleanup

When history exceeds one batch the scheduler processes bounded pages within its time budget and
continues on subsequent passes.

#### SC-wm1a — Minimum window of completed history

The scheduler configuration sets a retention period of one second. Cleanup keeps the history of a
workflow completed thirty seconds ago and deletes the history of a workflow completed two minutes
ago.

#### SC-gcp1 — Application isolation and long execution

Two applications share a schema. Only the configured application loses its expired history. A
workflow started three days ago and completed half an hour ago stays available with a one-hour
window. The DBOS completion clock counts epoch milliseconds. A record exactly at the cutoff is kept,
and one completed a millisecond earlier is eligible for cleanup.

### BR-gcp2 — Retention preserves the dependencies of live executions

The history of a workflow must not be deleted if it is needed by an unfinished or still retained
parent. The protection must extend to the chain of descendants and to references to children in
saved steps, including those copied when forking. The inputs, outputs, steps, awaited messages and
transactional checkpoints of unfinished workflows are kept. Cancellation counts as completion for
retention; the retention period of its history starts at the moment of cancellation. Resuming before
the history is deleted clears the completion time.

#### SC-gcp2 — Completed grandchild of a live parent

A parent is waiting for a message or a timer; its child and grandchild completed earlier than the
retention period. Cleanup keeps the whole chain and the checkpoints needed for recovery. After the
parent completes and the history periods expire, the chain may be deleted.

#### SC-gcp3 — Fork with a saved reference to a child

A forked workflow continues execution from a copied step that refers to a completed child of the
original workflow. Cleanup keeps the child until the forked process completes and its history period
expires, even if the original workflow has already been deleted.

### BR-gcp3 — Cleanup limits load and continues the pass

The automatic check must run every five minutes by default. One pass must use bounded batches and a
time budget, record progress between batches and continue an unfinished pass at the next check. An
identical completion time of several workflows must not enlarge a batch. Skipped protected rows must
not cause a repeated traversal from the start of the table in each batch. The automation must not
perform a full blocking compaction of tables or poll queues for the sake of cleanup.

#### SC-gcp4 — Large history after downtime

History exceeding one batch has accumulated; several workflows completed in the same millisecond.
Cleanup performs bounded commits, saves its position after the budget is exhausted and continues
from it at the next check. Rows needed by live workflows are kept; the rest are gradually deleted.

### BR-gcp4 — A shared schema has one consistent cleanup

Only one cleanup pass at a time is allowed for one system schema. Resume, fork, import and the start
of execution must not overlap with the deletion of the data they need. A competing background
cleanup attempt must yield to a busy schema without a long wait. Only the system schema
`workflows.schema`, whose checkpoints are in the runtime business database, is cleaned up. Before
cleanup starts, the scheduler must reject a configuration in which any API or worker runtime uses a
different business database for transaction checkpoints. The system database may be separate.

#### SC-gcp9 — Incompatible checkpoint databases

A scheduler and a worker share a DBOS schema but use different business databases. Scheduler startup
fails before readiness. The status, checkpoints and reuse barriers remain unchanged.

#### SC-gcp5 — Competing cleanup and resume

Two nodes start cleanup of a shared schema. One runs, the second yields. If a resume obtained the
execution protection first, cleanup yields and keeps its checkpoints. If the history has already
been deleted, the resume does not create a process with a partially cleaned history.

### BR-gcp5 — Deletion covers all checkpoints and orphans

After the period expires and dependencies are checked, the status, input, output, step results and
`transaction_completion` must be deleted, including the checkpoints in a separate business database.
Orphaned payloads and transactional results without an existing owner and without a retained
reference must be deleted after a one-hour safety interval. Reuse of an ID being cleaned up must be
blocked until all its checkpoints are deleted. A failure between databases must not lead to the loss
of checkpoints of an existing workflow or to skipping an unfinished cleanup page.

#### SC-gcp6 — Deletion in parts and restart

The status of an expired workflow has been deleted, but its large set of steps and transactions is
still being cleaned up in batches. An attempt to start or import with the same ID is rejected. After
all checkpoints are deleted, the temporary barrier is lifted; new executions do not receive old
results. Previously created orphans are also deleted without changing business tables.

#### SC-gcp7 — Unavailable business database

The system database is available, but deleting transactional results in the business database fails.
The position of this page does not advance, the temporary barriers are kept, and connections and
locks are released. After access is restored, the next pass safely repeats the page.
