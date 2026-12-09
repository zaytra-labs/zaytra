# Automatic cleanup of DBOS history

Contract: [[specs/canonical/services/workflow-control/control-storage]] (BR-wfr5, BR-gcp2–BR-gcp5).
The "outcome lives in the domain table" principle: [[specs/docs/patterns/workflow-outcomes]].

Workflow Control runs one pass per system schema once the application policy takes effect. By
default the check happens every 300 seconds (`application_policy.interval_seconds`), history is kept
for `control_plane.retention_seconds` after `completed_at` (3600 seconds by default, but not less
than one minute), and there is no timeout for a live workflow. Registration does not overwrite
existing policies. Policies with different TTLs in the same schema are accounted for separately; an
unknown or disabled application, or a NULL retention, protects its statuses. Only the
`workflows.schema` system schema is cleaned: its business checkpoints live in the `DATABASE_CLIENT`
database. An application policy with a different schema is skipped with a warning.

Service code does not depend on the chosen retention period: after a workflow completes, its DBOS
record is not read, and the outcome is stored in domain tables. Therefore the period can be reduced
down to the minimum window without changing service behavior.

## Batches and progress

The mechanism is implemented in the DBOS fork (`retainWorkflowHistory` in `history_retention.ts`);
Workflow Control calls it from `HistoryRetentionRepository`. A shared PostgreSQL advisory lock
`dbos.retention.<schema>` serializes passes across Workflow Control nodes. A pass takes one system
connection and one business connection from different pools, even when both databases are actually
the same. The pass budget is five seconds, and the page size is the minimum configured application
batch size, 500 by default. Each SQL statement is limited to two seconds, and waiting for a regular
lock to 100 ms. Budget exhaustion is checked between pages; the current bounded page may finish
after the budget. No single long transaction is used.

`dbos.history_gc_state` stores the phase, a composite PK cursor, and the time of the last orphan
search. Phases: statuses; once a day, an orphan search across inputs, outputs, steps, and business
checkpoints; cleanup of marked IDs and removal of temporary barriers. Protected rows also advance
the cursor; the last page does not turn into an unbounded DELETE. After a full pass, a new one
begins. A row that appears below the cursor is considered in the next pass. Thus five minutes is the
check frequency, not a guarantee of deletion exactly when the period expires. After a long downtime,
several checks may be needed. The position is preserved across restarts.

## Dependencies and concurrency

For a page of expired statuses, the reverse chain of parents is built via `parent_workflow_id` and
`operation_outputs.child_workflow_id`. Any retained ancestor protects the candidate; UNION stops
cycles. The index on the child reference avoids scanning all steps for each node. A parent with an
expired TTL that is not yet marked for cleanup and not included in the current batch also protects
the child: otherwise the parent could resume after the child's result was deleted. A family that
fits entirely in the batch is marked atomically. Protected children outside such a batch are
considered by the next full pass. This also protects completed grandchildren and references copied
by the SDK on fork. The original fork itself is not needed after copying: the copy owns its own
inputs and checkpoints, and references to children are protected separately. Creation age plays no
part in deciding whether completed history has expired.

A separate mutation advisory lock is taken exclusively by cleanup for one page of statuses or of the
orphan search. Waiting is limited to 100 ms: new shared requests do not overtake a queued exclusive
request, and on timeout the pass yields until the next check with a warning
(`blockedBy: "writers"`). A status write, resume, and a child reference take the shared lock via a
PostgreSQL trigger; fork, import, and resume take it before reading or modifying history. Other
inserts only check the committed barrier: they belong to a workflow with an existing status. Queues
get no additional network requests or polling loops for the sake of cleanup. Regular transitions of
a live workflow do not require this lock: an unfinished status is protected regardless of age.

Expiry is recorded with a `history_gc_pending` entry. If cascading messages, events, or streams do
not fit into the batch, the status remains until they are deleted in batches; once expiry is marked,
a policy change no longer resumes the already cleaned part of the history. The status is deleted
only after these FK tables are emptied. The barrier forbids a new start/import, a new reference, and
new payloads for the ID being cleaned until the payloads and checkpoints are deleted. Inputs,
outputs, steps, and `transaction_completion` of marked IDs are deleted by the ID index in bounded
batches without the mutation lock. The orphan search walks tables by PK and only marks IDs without a
status and without a reference from an existing owner; rows older than an hour are considered. A
checkpoint of a live or resumed workflow is not deleted by age.

For `transaction_completion`, Workflow Control explicitly uses the `DATABASE_CLIENT` business pool
and the `DBOS_TRANSACTION_SCHEMA` schema (`dbos`), matching `DatabaseModule`. The system lock is
never held during a business transaction. The orphan search reads a business page without it, and
under it only checks the owner and commits the barrier together with the cursor; after the barrier,
a workflow with the same ID cannot be imported or started. Deletion is performed by the marked-IDs
phase. Barriers are removed and the cursor advanced in a single system transaction after both
databases are empty for the page; a failure between commits repeats the idempotent deletion. An
unavailable business database leaves the cursor and barriers in place. Business tables are not
modified.

Cancellation keeps the checkpoint until the period after `completed_at` expires. A late result of an
already cancelled execution may become an orphan and is cleaned by the next pass after the safety
interval. Deleted history is not a permanent idempotency registry: new business commands do not
reuse old workflow IDs. DBOS recovery, recv, and sleep of a live workflow keep their data; TTL does
not cause cancellation. A manual import of expired history is a new operator operation that should
be performed only after cleanup of the corresponding ID has finished.

## Startup

The cursor, temporary barriers, triggers, and indexes are created by the fork's system schema
migrations, applied by the standard `dbos schema` when the workflows database is initialized. The
fork's migrations are versioned in `dbos.zaytra_dbos_migrations`, separately from the upstream
`dbos.dbos_migrations`, and run after the upstream ones. Table compaction is not part of the
migration; the automation does not run VACUUM FULL and does not run VACUUM on every check.
Autovacuum makes freed space reusable; file sizes may not shrink immediately after DELETE.

A separate orphan deletion script is not needed: the first pass looks for them immediately,
including `transaction_completion`, then the search repeats once a day. A read-only monitoring query
should check the age of completed history taking dependencies into account, the number of orphans,
and cursor progress, not just the total database size.

## Verification

`services/workflow-control/src/control/historyRetention.integration.test.ts` checks dependencies,
batches, orphans, and concurrency on isolated databases of a local PostgreSQL. The test runs only
when `HISTORY_GC_TEST_ADMIN_URL` is set (a `localhost` address) and uses the built fork
(`yarn build:dbos`); without the variable it is skipped.
