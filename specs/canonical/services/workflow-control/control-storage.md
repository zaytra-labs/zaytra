---
id: "wfc2"
type: feature
title: Storage of workflow control state
service: workflow-control
owners:
  - workflow-control
---

## Requirements

### BR-wfca — Mandatory start of the control plane

The API owner must start Conductor on each stack start. Every DBOS executor must connect to
Conductor in its own stack. Worker authentication and recovery must work without environment
overrides. An invalid configuration must abort startup.

#### SC-wfck — Startup without Conductor overrides

The stack starts with valid workflow settings and no Conductor overrides. Conductor registers the
configured applications, accepts authenticated connections and runs automatic recovery.

#### SC-wfcl — Restart and invalid configuration

After a restart with an unchanged configuration, workers use the same address and consistent
authentication keys. If the API owner or its port is missing, or the connection address is invalid,
bootstrap ends with a configuration error without declaring the stack ready.

### BR-wfc2 — Application isolation

Each recovery attempt must target an incarnation registered for the same application. The
application identity, execution source and creation time must remain immutable.

#### SC-wfc2 — Target from another application

Application A cannot recover an incarnation of B even when both applications use the same executor
ID.

#### SC-wfc6 — Immutability of the execution source

Changing an application's identity or creation time is rejected. Updating the executor timeout is
allowed.

### BR-wfc3 — Bounded recovery transport

Each request must finish with an executor response or an error. A probe may try another compatible
executor within its deadline. A recovery request must reach at most one executor. The transport must
discard expired requests in bounded batches.

#### SC-wfc7 — Restart of the control node

A node restarts before an executor responds. The transport does not replay the unfinished command.

#### SC-wfcj — Late response

After a timeout, a late response cannot complete a new request to the same executor.

### BR-wfc5 — Distinguishing executor incarnations

The storage must distinguish incarnations of the same DBOS executor. For one application and
executor ID, only one incarnation that has not been retired may exist. The application, incarnation
identifier, DBOS executor ID, application version, runtime, process instance and incarnation
registration time must remain unchanged.

#### SC-wfc5 — Process replacement

When the executor reconnects, the previous incarnation is atomically retired, and the new one is
saved with a separate identifier. Two current incarnations of the same identity are not allowed.

#### SC-wfc8 — Immutability of an incarnation

Changing the identity or registration time of an incarnation is rejected. Updating its heartbeat and
lifecycle state is allowed.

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
transport requests and selection of dead incarnations for recovery must run on a separate expiry
pass once per minute by default. The expiry interval must be at least one tick. Recovery must begin
in the pass that detects a dead executor. Invalid intervals must abort startup.

#### SC-x6dp — Infrequent expiry pass

The default configuration renews the lease twelve times per minute. An executor whose timeout
expires between passes becomes DEAD in the next pass. Recovery starts immediately when a compatible
recipient exists.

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

### BR-wfc9 — Worker orchestration boundary

Conductor must limit commands to executor identification, pending workflow checks and recovery.
Its HTTP interface must remain limited to health and readiness for application clients.
Authorized Ops inspection must use a separate read-only broker interface and the Operations
Ops schema. Workflow Control must publish no tenant or operator GraphQL subgraph or operator
intervention action.

#### SC-wfch — Separate operator inspection and Conductor recovery

The health and readiness endpoints respond on the Conductor port. Operator inspection and
control requests there return HTTP 404. The tenant schema exposes neither. The Ops schema
shows retained data through the broker without any resume or cancel action.

### BR-wfr2 — Background recovery and repeated checks

Recovery must remain a separate background process. The controller must select a healthy executor of
the same application and a compatible version, check the remaining workflows and make a new attempt
if necessary. The next attempt after a response or an error must start with a fresh check. Retiring
the original incarnation is allowed only after the absence of remaining work has been confirmed.
Competing controllers must coordinate per application and executor; checks of an old incarnation
must not change the new one.

Without a compatible healthy executor or when another node owns recovery, the controller must wait
for the next check without repeated warnings. Storage and unexpected errors must remain visible.

#### SC-wfcu — Waiting for an executor

An executor with an expired heartbeat or node lease cannot receive recovery. When a healthy executor
of the same application and version connects, recovery continues at the next check.

#### SC-r9k2 — Bounded executor read

Recovery reads the incarnation identity, application version and state. A heartbeat restores the
current disconnected incarnation without fetching a workflow catalog.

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
must also recover executors of several projects without exposing their execution data.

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
