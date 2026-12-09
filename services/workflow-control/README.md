# Workflow control

`workflow-control` provides direct reads of DBOS state and a "request → executor → response or
error" model. DBOS remains the single source of truth for execution, checkpoints and its own
idempotency. Lists, point reads, tenant scope and workflow relationships are read directly from
`workflow_status`; no separate history projection is created.

The `workflow_control` schema lives in the dedicated workflow system database from
`workflows.dbos_database_url`, next to the standard DBOS system schema, but not inside it. The
service runtime uses its own bounded pool to this database. The shared business-database
`DATABASE_CLIENT` is not used for Workflow Control storage; it is needed only by DBOS history
cleanup, to delete `transaction_completion` checkpoints.

## Commands and API

Admin GraphQL is a federation subgraph. IAM and Project provide the trusted actor, permissions and
project; a workflow and a specific executor incarnation are addressed by global ID. User recovery is
available only for an executor that belongs to a single current project; system recovery has no such
restriction. Executor, deployment operator and Admin user credentials are separate.

`workflowCancel`, `workflowResume`, `workflowFork`, `executorRecover` return `DbosCommandPayload`:
`success`, the immediate `result`, `newWorkflowId` for fork, and `userErrors`. Transport errors are
passed as GraphQL errors with `extensions.code`. The `reason` field is an optional audit comment.
There is no mandatory `idempotencyKey`, no control-operation state and no manual outcome resolution.

REST `POST /control/v1/applications/:applicationId/commands` returns the executor response with HTTP
200 or an error. No healthy executor is 503 / `NO_HEALTHY_EXECUTOR`, no response is 502 /
`EXECUTOR_REQUEST_FAILED`; a negative SDK response is 502 / `EXECUTOR_COMMAND_FAILED`. The API does
not return 202 or a durable operation identifier. The attempt history is available to the operator
via `GET /control/v1/applications/:applicationId/audit?after=<uuid>`.

A transport error does not prove that the command was not executed. All user mutations are sent to a
single selected executor without automatic retry, including fork, cancel, schedules and retention.
Reads may pick the next candidate within a shared deadline. The `new_workflow_id` identifier passed
by the calling code keeps DBOS SDK semantics.

## Delivery between nodes

Each executor incarnation is bound to a specific WebSocket owner. A request is placed into
`UNLOGGED transport_request` with a unique ID and a deadline, then `NOTIFY` addresses the current
owner node. The dispatcher accepts only notifications: there is no periodic scan for delivering or
replaying requests. After a restart the process gets a new node ID. A lost notification ends in a
timeout; an unfinished user command is not recovered from storage.

The temporary record is deleted after a response or timeout; background cleanup deletes expired
records. Completion is addressed to the initiating node with a separate `NOTIFY`; reading the table
once per second remains only a fallback for a lost notification. Limits: 256 pending requests per
router, 32 in-flight handlings per dispatcher, 32 WebSocket requests per connection and 512 per
gateway. The gateway checks `request_id`, the response type and the source connection. A late
response cannot complete another request. Authorization and owner freshness are checked before
sending; the network call is not made inside a retryable transaction.

## Automatic recovery

Losing the connection moves the current incarnation to DISCONNECTED. After the executor timeout (60
seconds by default) it becomes DEAD. When the heartbeat or the control-node lease is lost, the
countdown relies on the last heartbeat. This is a failure-detection policy, not proof of a physical
stop. Timeout transitions, deletion of expired transport requests and of audit older than 30 days,
and then selection of dead incarnations and running the policy are performed by the expiry pass once
every `control_plane.expire_interval_ms` (60 s by default). DEAD occurs with a delay of up to this
interval, recovery starts in the same pass, and the policy and the transition to RETIRED lag by no
more than one interval. On the `control_plane.tick_interval_ms` tick (5 s by default) only the node
heartbeat runs; the node lease is three ticks, readiness is lost after two missed ones. Reconnecting
before the timeout atomically replaces the old incarnation and prevents its recovery. The process
re-registers an expired lease of its own unique node ID: this lets the local runtime continue
working after host sleep or a long event loop stall. After resuming, the ownership freshness of each
executor incarnation is checked separately.

A background controller under a PostgreSQL advisory lock for the application / stable executor ID
pair checks the remaining workflows through a compatible executor. If there is work, it sends
recovery; after a response or error the next pass re-checks the work. Only a fresh check with no
work moves the incarnation to RETIRED. The lock is released when the attempt finishes or the
database connection is lost; a new registration of the same identity is not allowed while checking
and sending recovery. Other executors and user commands are not held by this lock.

The shared background selection returns only IDs of dead incarnations that already have a healthy
recipient of the same application and version with a valid heartbeat and node lease. A missing
recipient means waiting for the next selection without separate attempts and repeated
`NO_HEALTHY_EXECUTOR` audit. The page limit is applied after this check, so old unavailable versions
do not crowd out incarnations ready for recovery. If the recipient is lost after selection, the
standard routing check still rejects the attempt; the next one starts with a fresh selection.
Recovery, heartbeat and state change read only the ID, executor ID, version and state of the target.
Heartbeat and state change return the same scalar fields instead of the full executor. Unchanged
`capabilities` are stored when the connection registers and are not rewritten on every ping.

The node waiting for a response reads only `completed`, `error` and `response` from
`transport_request`. The schedule list in Admin passes the executor `context_contains` with the
current project ID: rows of other projects are filtered out by an SQL filter on the executor side
before their context is loaded, and the exact project check against the context is kept.

Policy observation (counting pending, alert and the recommended number of executors) is enabled by
`control_plane.policy_observation: true`; it is disabled by default and does not load the executor
with aggregate queries. When enabled, each policy run fetches the aggregates anew. An alert error is
logged separately and does not interrupt retention. The desired-executor-count observation is kept
as a recommendation.

## Reading DBOS

Workflow queries use parameterized SQL against the configured DBOS system schema and a mandatory
scope by `application_name`. Tenant access is determined only by the verified
`attributes.zaytraProjectId`; the service and other Zaytra identities are extracted from DBOS
attributes without parsing the workflow input. Connections use keyset cursors and do not walk
history via OFFSET.

Workflow definitions are not stored separately. Admin shows the union of declarations from the
capabilities of healthy connected executors. Identical declarations are collapsed, conflicting
declarations of the same identity are rejected.

## Storage and audit

`application` and `executor` hold the source registry and the incarnation lifecycle; `credential`,
`control_node`, `application_policy` hold settings and infrastructure state. `request_audit`
contains an attempt of a mutating command: actor, application, command with target, optional
comment, observed response or transport error. Read commands (`readCommands`) are not audited. For
automatic mutating policy commands only a technical summary of the response is stored. Audit is kept
for 30 days and purged in batches of 500 rows. A record without a result after a crash only
indicates an attempt; audit is not used for admission or replay. Audit write errors go to the
technical log and do not block commands.

On the first registration of an application, a retention policy is created with the period
`control_plane.retention_seconds` (one hour by default) and a batch of 500. The operator setting
takes precedence and is not overwritten by re-registration. Regardless of the period, completed
history is kept for at least one minute (`MIN_COMPLETED_HISTORY_MS`). Services do not read DBOS
history after a workflow completes, so their behaviour does not depend on the period.

History cleanup is performed by `HistoryRetentionRepository` via `retainWorkflowHistory` of the DBOS
fork: one pass per `workflows.schema` system schema when at least one policy of its applications is
due. The pass runs under the schema advisory lock, is limited to a 5-second budget and to pages of
the smallest configured batch size, stores its cursor in `dbos.history_gc_state`, keeps the parent
chains of live workflows and looks for orphans once a day. `transaction_completion` checkpoints are
deleted through the `DATABASE_CLIENT` business pool. An application policy with a different system
schema is skipped with a warning. Details: [[specs/docs/architecture/dbos-history-retention]].

SQL lives in `migrations/domains/`; the build copies it into `dist/migrations`. Migrations use
`node-pg-migrate`, `databaseRef: workflows` and the `workflow_control` schema; the Zaytra CLI
applies them to `DBOS_DATABASE_URL`. The initial schema was changed without a compatibility layer or
backfill. Existing local experimental databases must be recreated separately; these changes do not
apply migrations automatically. Use the `yarn zaytra` commands for development.

Contract: [[specs/canonical/services/workflow-control/control-storage]]. Policy basis:
[Conductor API](https://docs.dbos.dev/production/conductor-api#how-operations-are-served) and
[Workflow Recovery](https://docs.dbos.dev/production/workflow-recovery#recovery-with-conductor).
