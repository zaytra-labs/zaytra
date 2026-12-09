---
id: "wfc2"
type: feature
title: Storage of workflow control state
status: draft
service: workflow-control
owners:
  - workflow-control
---

## Requirements

### BR-wfca — Mandatory start of the control plane

The service's API owner must start the control plane and the protected operator API on every stack
start. Workers must connect to the control plane of the same stack. The absence of optional
environment overrides must not disable control and recovery. Connection and authentication
parameters must be consistent across replicas and be preserved across restarts with an unchanged
configuration. An invalid configuration must abort startup instead of running with a disabled
control plane.

Policy observation — counting pending workflows, alerting when a threshold is exceeded and
recommending the number of executors — is not part of the mandatory core and must run only when
explicitly enabled in the service configuration. Recovery, the execution timeout and history cleanup
must not depend on this setting.

#### SC-wfck — Startup without Conductor overrides

The stack has valid workflow and service API owner settings. The separate Conductor and operator API
environment variables are absent. The control plane starts, registers the application, accepts
authenticated worker connections and performs background recovery.

#### SC-wfcq — Policy observation is disabled

Policy observation is not enabled in the service configuration. When a policy fires, the control
plane does not request pending workflow aggregates from the executor, does not save an observation
and does not send alerts, but does perform history cleanup and the execution timeout. After
observation is enabled, the next policy run saves the pending count, the alert flag and the
recommended number of executors.

#### SC-wfcl — Restart and invalid configuration

After a restart with an unchanged configuration, workers use the same address and consistent
authentication keys. If the API owner or its port is missing, or the connection address is invalid,
bootstrap ends with a configuration error without declaring the stack ready.

### BR-wfc1 — Direct reading of execution state

The service must read workflows directly from the DBOS system table without a separate history
projection. Each read must be limited to the registered application and the trusted project from the
Admin context. The absence of a workflow definition or of its parent must not prevent reading the
run.

#### SC-wfc1 — Workflow without a definition

DBOS contains a workflow of a known application, but healthy executors do not report its definition.
The workflow is available to the current project immediately after the DBOS commit and does not
require registering a definition or background observation.

### BR-wfcb — Current definitions of connected executors

The service must build the list of definitions from the declarations of healthy connected executors
and must not store a historical copy of these declarations. Identical declarations with the same
application, class, DBOS instance name (`configName`), name and version must be merged. Instances of
the same class with different `configName` values, for example workflows of different Apps, are
different definitions. Differing declaration content with the same identity must end the request
with the `INCONSISTENT_WORKFLOW_DEFINITION` error. The absence of healthy executors must return an
empty list of definitions and must not prevent reading workflows directly from DBOS.

#### SC-wfcn — Merging declarations

Several healthy executors of the same version report an identical definition, and another version
reports its own declaration. The list contains one entry for the first identity and a separate entry
for the other version; filters, sorting, pagination and `totalCount` are applied to the merged
result.

#### SC-wfco — Declaration conflict

Two healthy executors report differing definition content with the same application, class,
`configName`, name and version. The definitions request ends with the
`INCONSISTENT_WORKFLOW_DEFINITION` error and does not pick one of the declarations arbitrarily.

#### SC-wfcp — No healthy executors

The application has no healthy connected executor. The list of definitions is empty and command
control is unavailable, but the workflows accessible to the project continue to be read directly
from DBOS.

### BR-wfc2 — Application isolation

A control operation must refer to a workflow or an executor incarnation of the same application.
Identical workflow identifiers of different applications must be distinguished. The application
identifier, name, environment, database reference, system schema and creation time must remain
unchanged. Another execution source must be registered as a separate application.

#### SC-wfc2 — Target from another application

An operation of application A refers to a workflow that was observed only in application B. Saving
is rejected. Once such an identifier appears in A, the operation can refer only to the record of A.

#### SC-wfc6 — Immutability of the execution source

A request audit is saved for a registered application. An attempt to change the identity or creation
time of the application is rejected; the audit continues to refer to the original source. Changing
the availability flag and the executor timeout is allowed.

### BR-wfc3 — Independent control requests

A control request must end with a direct response from the executor or with a request error. The
service must not create a durable control operation or require an idempotency key or a justification
for admission. A failed or unfinished request must not block subsequent commands for the workflow,
executor or application. The identifiers and idempotency of DBOS itself must be preserved.

#### SC-wfc3 — Competing commands

Two authorized requests target the same workflow. Each is admitted independently of the result of
the other, subject to load limits; an idempotency key and a justification are not required.

#### SC-wfc7 — Restart of the control node

The control node restarts after accepting a command and before receiving a response. The unfinished
command is not replayed from the audit or the transport storage; its execution after the restart is
not guaranteed.

#### SC-wfca — Isolation of the recovery target

A recovery request addresses a specific incarnation. The stable executor ID is determined from the
record of the same application; a matching executor ID of another application does not affect
admission.

### BR-wfc4 — Executor access errors

When there is no healthy compatible executor, REST must return 503 and GraphQL must return the code
`NO_HEALTHY_EXECUTOR`. When there is no response or the transport fails, REST must return 502 and
GraphQL must return `EXECUTOR_REQUEST_FAILED`. A transport error must not prove the absence of an
external effect, create an UNKNOWN state, or require reconciliation or an operator decision. Losing
the response to a mutating user command must not start a background retry. Read retries are allowed
within the deadline. A late response must not complete another request.

#### SC-wfc4 — Lost cancel response

The executor receives cancel, but the response is lost. The request ends with a transport error; the
next command for the same workflow is admitted without manually resolving the previous outcome.

#### SC-wfc9 — Lost fork response

The executor receives fork, but the response is lost. The service returns a transport error and does
not resend the fork in the background. A new user request is an independent command.

#### SC-wfci — Unavailable source

The application has no healthy executor. REST returns 503, GraphQL returns `NO_HEALTHY_EXECUTOR`. If
the selected executor does not respond, 502 and `EXECUTOR_REQUEST_FAILED` are returned respectively.

#### SC-wfcj — Late response

After a timeout, a new request to the same executor starts. A response with the identifier of the
old request does not complete the new one and does not change the already returned result.

### BR-wfc5 — Distinguishing executor incarnations

The storage must distinguish incarnations of the same DBOS executor. For one application and
executor ID, only one incarnation that has not been retired may exist. The application, incarnation
identifier, DBOS executor ID, application version, runtime, process instance and incarnation
registration time must remain unchanged.

#### SC-wfc5 — Process replacement

When the executor reconnects, the previous incarnation is atomically retired, and the new one is
saved with a separate identifier. Two current incarnations of the same identity are not allowed.

#### SC-wfc8 — Immutability of an incarnation

A control operation refers to a registered incarnation. Attempts to replace its identity or
registration time are rejected. Updating the heartbeat, capabilities and state is allowed as long as
the other constraints are met; the audit keeps the identity of the original target.

### BR-wfc6 — Request audit

The audit must record the attempt of a mutating command, the initiator from the trusted context, the
application, the target, the time and the observed response or transport error. A comment is
optional. Commands that only read execution state (workflow lists and cards, steps, events,
schedules, queues, versions, aggregates, metrics, export and the check for remaining work) must not
be recorded in the audit regardless of the initiator. The audit must not control command admission,
replay commands or promise a proven outcome of an external effect. A record without a response after
a process crash must remain only evidence of the attempt. The retention period is 30 days; deleting
old audit records must not affect commands or DBOS idempotency. For automatic mutating commands of
the system policy, it is allowed to store, instead of the full response, its technical summary with
the type, identifier, error and success flag. User and operator mutating commands must store the
observed response in full.

#### SC-wfcb — Observed result

Two requests to the same target end with a response and with a transport error. The audit
distinguishes the attempts and their initiators without establishing a common order of control
operation transitions.

#### SC-wfcc — Audit expiry

An audit record older than 30 days is deleted. Workflow control remains available. An audit write
error is recorded in the technical log and does not block a new command.

#### SC-wfcm — Reading without audit

The administration page periodically refreshes the workflow and executor lists, the system policy
reads aggregates, and recovery checks the remaining work. None of these reads creates an audit
record. The system policy's execution timeout stores in the audit a technical summary of the
response without its content, while the response of an administrator's mutating command is stored in
full.

### BR-wfo1 — Bounded direct history reading

Workflow lists must use keyset pagination by the selected order and the workflow identifier, must
not perform an OFFSET traversal of the history and must not create copies of rows or WAL outside
DBOS. Filters, counting and the tenant scope must be applied in the system database before a page is
returned.

#### SC-wfo1 — History growth

The history contains a large number of completed workflows. A request for the next page uses the
cursor of the last row, does not re-read previous pages and does not write observation data.

#### SC-wfo2 — Immediate change of an old workflow

An old workflow changes after recovery or resume. The next read returns the state after the DBOS
commit without waiting for an active pass, an explicit refresh or a periodic reconciliation.

### BR-wfr5 — Consistent bounded retention

When an application is registered, the service must create a retention policy for completed
workflows with the period from the `control_plane.retention_seconds` setting, by default one hour
after `completed_at`, unless the operator has previously set another policy. The configured period
of an application applies only to its history. Regardless of the configured period, completed
history must be kept for at least one minute: callers awaiting the result of a queued workflow poll
its record roughly once per second, and earlier deletion would lose the result. If there is no
policy, the application is disabled or retention is disabled, the application's history is kept. The
workflow start does not determine the age of completed history. Retention expiry must not cancel an
unfinished process; the execution timeout is configured independently and is absent by default.

The behavior of services must not depend on the chosen period: an outcome needed after completion is
stored in the domain table according to BR-r9w4. After the history is deleted, the guarantee of
retrieving the result again by the previous ID ends. Business commands must use new IDs for new
executions and their own domain idempotency constraints; deleting DBOS checkpoints does not change
business data. No separate copy of the history is created. Cleanup of audit records older than 30
days and of expired transport records must also run in bounded batches.

#### SC-wfr9 — Default policy

A new application is registered without an operator policy and without
`control_plane.retention_seconds`. A retention period of one hour and a batch size of 500 are
created for it. If the setting is specified, the period is taken from it. Repeated registration does
not overwrite subsequent operator settings.

#### SC-wfra — Batched cleanup

The number of completed workflows and audit records older than the period exceeds the batch size.
One run processes the history in pages no larger than the configured batch size within the pass
budget and deletes at most 500 audit records, leaving active workflows accessible; subsequent runs
continue the cleanup.

#### SC-wm1a — Minimum window of completed history

The application policy sets a retention period of one second. Cleanup keeps the history of a
workflow completed thirty seconds ago and deletes the history of a workflow completed two minutes
ago.

#### SC-gcp1 — Different periods and long execution

Two applications use a shared system schema and periods of one hour and thirty days. The history of
the first application completed two hours ago is deleted, that of the second is kept. A workflow
started three days ago and completed half an hour ago is kept. At the exact one-hour boundary the
history is kept. A process without a completion time continues executing regardless of its age.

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
`workflows.schema`, whose checkpoints are in the runtime business database, is cleaned up; an
application policy with a different system schema must be skipped with a warning in the log.

#### SC-gcp5 — Competing cleanup and resume

Two nodes start cleanup of a shared schema. One runs, the second yields. If a resume obtained the
execution protection first, cleanup yields and keeps its checkpoints. If the history has already
been deleted, the resume does not create a process with a partially cleaned history.

#### SC-gcp8 — Application with a different system schema

An application's policy fires, but its system schema differs from `workflows.schema`. Its history is
not cleaned up, a warning is written to the log, and the history of applications of the main schema
is cleaned up in the same pass.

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

### BR-wfc7 — Authenticated executor connection

An executor WebSocket connection must be accepted only for a configured application and when the
Conductor key matches. After connecting, the service must request the executor's identity before
admitting control commands. An invalid message, a failed handshake or a response with a foreign
request identifier must not register the executor.

HTTP 401 must be returned only for an invalid key of the specified application, including a revoked
key. A disabled application with a valid key must receive HTTP 403. Unavailability of the key check
and a graceful node shutdown must return HTTP 503, not HTTP 401.

#### SC-wfcd — Connection with a wrong key

An executor opens the endpoint of a configured application with a wrong Conductor key. The HTTP
upgrade is rejected with HTTP 401, the connection does not appear in the registry of live executors
and no new incarnation is saved.

#### SC-wfcr — Key check unavailable

When the executor connects, the key storage is temporarily unavailable. The service returns
HTTP 503. After the storage recovers, the same valid key allows connecting without restarting the
control plane. If the application is disabled, a valid key receives HTTP 403.

#### SC-wfce — Successful handshake

An executor connects with the correct application and key and answers `executor_info` with its full
identity. The service registers a new incarnation, binds it to the connection and only then makes
the executor available for typed commands.

### BR-wfcc — Continued operation after a storage failure

An error in the background check of the storage or of connection ownership must not stop the control
plane or forcibly close existing connections. The service must repeat the check at a limited rate
and restore readiness after a successful update of the node heartbeat. Sending commands must check
the current ownership and key validity independently of whether the transport connection is kept.

#### SC-wfcs — Recovery without reconnecting

Updating the node heartbeat fails with a database error. The existing executor connection remains
open, the service is temporarily not ready and repeats the update after the tick interval, five
seconds by default. After a successful update, readiness is restored without a restart. Loss of
ownership or revocation of the key prohibits sending commands through the existing connection but
does not close it.

#### SC-wfct — Live connection after a timeout

An executor incarnation moved to DEAD or was retired after a timeout, but its WebSocket is still
alive. The next heartbeat must register a new incarnation on the same connection and restore the
executor's availability for commands. Registration must be coordinated with recovery; when the lock
is busy, the next heartbeat retries without disconnecting. A late heartbeat of an old connection
must not displace a newer active incarnation. Parallel heartbeats must not create several
incarnations; a connection that closed during registration must not return to the registry of live
connections.

### BR-v2hn — Frequency of control plane background checks

On a tick with a configurable interval, 5 seconds by default, only the node heartbeat must run. The
node lease must survive two missed heartbeats, and node readiness must be lost after two missed
heartbeats. Executor transitions to `DISCONNECTED` and `DEAD` by timeout, deletion of expired
transport requests, deletion of audit records older than the retention period, and then the
selection of dead incarnations for recovery and the policy run must be executed by a separate expiry
pass with a configurable interval no shorter than the tick, once per minute by default. The pass
interval must not change retention periods, the batch size or deletion conditions. The transition to
`DEAD` may lag by at most the pass interval; recovery after the transition to `DEAD` must not lag,
while the policy run and moving a recovered incarnation to `RETIRED` may lag by at most the pass
interval. Invalid intervals must abort startup.

#### SC-x6dp — Infrequent expiry pass

The node runs with the default settings. Within a minute it renews the lease twelve times and runs
the expiry pass with the selection of dead incarnations and the policy check once. An executor whose
timeout expired between passes becomes `DEAD` on the nearest pass, and recovery starts in the same
pass if a compatible recipient exists. If a policy fired between passes, it runs on the nearest
pass.

#### SC-n4rb — Invalid interval

The tick interval is set to less than one second, or the expiry pass interval is set shorter than
the tick. Startup of the control plane is aborted with a configuration error instead of running at a
different frequency.

### BR-wfc8 — Executor connection lifecycle

For an accepted connection, the service must match each response with the original request, the
command type and the same connection. A ping from an accepted executor must update the heartbeat of
its current incarnation. A disconnect must move the current incarnation to `DISCONNECTED`, cancel
the pending responses of this connection and must not change the incarnation that replaced it.

#### SC-wfcf — Replacing an executor connection

A new authenticated connection is established for the same stable executor ID. The previous
connection is closed, the new incarnation becomes current, and a subsequent disconnect event of the
previous connection does not move the new incarnation to `DISCONNECTED`.

#### SC-wfcg — Connection loss during a command

After a typed command is sent, the executor connection closes before a response. The pending call
ends with an error, the current incarnation is marked as `DISCONNECTED`, and a response from another
executor with the same request identifier is not accepted as the result of the command.

### BR-wfc9 — Administrative boundary of DBOS control

The service's administrative API must be provided as a GraphQL subgraph and must contain only DBOS
observation and control. The service must not own users, organizations, memberships, roles,
permissions or API tokens. The authority, tenant scope and initiator of a control operation must be
determined from the trusted Admin context of IAM and Project, not from the operation's input data.
The database reference of the execution source must not be published through the Admin GraphQL API.

#### SC-wfch — Control operation in the current Admin context

An authenticated user requests a control operation by the global ID of a workflow or an executor
incarnation. The service determines the user and the accessible tenant scope from the Admin context,
rejects an inaccessible target and does not accept in the input an organization, project, role,
permission, operation initiator, stable DBOS executor ID or the database reference of the execution
source.

### BR-wfr2 — Background recovery and repeated checks

Recovery must remain a separate background process. The controller must select a healthy executor of
the same application and a compatible version, check the remaining workflows and make a new attempt
if necessary. The next attempt after a response or an error must start with a fresh check. Retiring
the original incarnation is allowed only after the absence of remaining work has been confirmed.
Competing controllers must coordinate per application and executor; checks of an old incarnation
must not change the new one. Recovery must not create a global lock on the application's user
commands.

The absence of a healthy executor and a competing recovery attempt must be treated as waiting for
the next background check and must not produce repeated error warnings. The background selection
must exclude incarnations without a healthy compatible recipient before starting a separate attempt,
reading the full executor description and creating a command audit record. Reads for recovery and
for checking the current incarnation must return only the necessary scalar fields without the
capabilities document.

#### SC-wfcu — Waiting for an executor

There is no healthy compatible executor yet. The shared background check does not select this
incarnation for a separate attempt and does not create repeated audit records with
NO_HEALTHY_EXECUTOR for it. The large capabilities document of the dead executor is not read. After
a healthy executor of the same application and version appears, the next check continues the
recovery. Expired heartbeats or an expired node lease do not make a recipient healthy. Storage
errors and unexpected errors remain visible in the log.

#### SC-r9k2 — Bounded executor read

An executor has a large capabilities document. A background recovery attempt reads only the target
identity, the application version and the state. Heartbeat and state changes also read and return
only these scalar fields. None of these queries receives the capabilities document. The unchanged
description of capabilities is saved when the connection is registered and is not rewritten on every
heartbeat.

#### SC-wfr2 — Loss of the recovery recipient

A recovery attempt ended with a transport error. A healthy executor of the same version appears. The
controller checks the remaining work again and, if there is any, sends recovery.

#### SC-wfr3 — Partially successful recovery

The SDK responded to recovery, but the next check finds remaining workflows. The controller repeats
the recovery. After a fresh response reporting no work, the incarnation is retired.

#### SC-wfr4 — Competing nodes

Two nodes detected the same dead incarnation. Only one at a time checks its work and sends recovery.
The other does not use a stale observation to complete the recovery.

### BR-wfr3 — Automatic recovery after a timeout

A disconnected executor must automatically move from DISCONNECTED to DEAD after the configured
timeout, 60 seconds by default, on the nearest expiry pass according to BR-v2hn. Recovery must not
require the operator to confirm a physical stop: the timeout is a failure detection policy.
Reconnecting before the timeout cancels the recovery of the old incarnation. The system controller
must also recover executors of several projects while keeping the tenant access restrictions of the
user API.

#### SC-wfr5 — Timeout expiry

An executor disconnected and did not reconnect before the timeout. The service marks it DEAD and
automatically starts recovery if a compatible executor exists; operator confirmation is not
required.

#### SC-wfr7 — Reconnecting before the timeout

An executor reconnects before the timeout. The new incarnation becomes current, the old one is
retired; recovery of the old incarnation is not started and its late events do not change the new
one.

#### SC-wfr8 — Executor shared by projects

An executor ran workflows of several projects and is lost. The system controller recovers it without
assigning it to a single project; a user of one project does not gain access to another project's
data.

### BR-wfr4 — Policies are independent of previous requests

The next policy run must evaluate the current state anew. An alert error must not stop retention or
block workflow control. Background requests must not create a global application lock.

#### SC-wfr6 — Alert error

The response to an alert is lost, or the executor returns an error. Retention runs in the same
policy run, and a user command is admitted regardless of the alert result.
