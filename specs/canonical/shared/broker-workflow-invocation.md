---
id: "p6r4"
type: shared
title: Contract for local and remote broker workflow start
status: draft
owners:
  - service-runtime
  - dbos
includes:
  - spec: "d7q2"
    ref: "[[specs/canonical/shared/broker-http-transport]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
related:
  - "[[specs/docs/packages/workflow-runtime/workflows]]"
  - "[[specs/docs/packages/service-runtime/service-broker]]"
tags:
  - broker
  - workflow
  - dbos
  - http
---

## Requirements

### BR-k3z7 — Workflow acceptance and execution are separated

The qualified workflow name must be resolved at the service's API owner for command acceptance. A
`direct` command without a selected queue must be executed through DBOS in the API runtime. When a
queue is selected for `direct`, or in `queued` mode, the API must durably enqueue the command in the
selected or mandatory queue, and the body must be executed by a compatible worker. Local command
acceptance must not bypass the selected queue. Starting another service's operation must be rejected
by the API owner before enqueueing.

#### SC-y8m2 — A Media workflow is started from Core

Core invokes a Media workflow. The Media API accepts the command and returns an identifier; a Media
worker receives it from the assigned queue. Neither Core nor the Media API without the worker role
executes the import body.

### BR-c5d9 — A remote start is confirmed after durable acceptance

The start endpoint must respond after the owner has durably accepted the workflow, and return its
stable identifier and acceptance status. The start must use
`POST /internal/broker/v1/workflows/start` and respond with `202 Accepted`. Workflow execution must
not hold the original connection until the business result is obtained.

#### SC-q2h6 — A long-running workflow is accepted

A remote workflow runs longer than the HTTP deadline of the start. The owner returns the
confirmation and identifier immediately after durable acceptance; closing the start connection does
not cancel the execution.

### BR-n7a4 — A repeated start joins the same workflow

A remote start must pass an idempotent identity and a derived stable workflow identifier. A repeat
of the same semantic start must join the existing execution or return its stored result. An
incompatible payload with the same identifier must end with a conflict.

#### SC-f9w3 — The start confirmation is lost

The owner accepted the workflow, but the caller lost the response and repeated the request with the
same identity. The owner returns the same execution; domain writes, child workflows, and effects are
not duplicated.

### BR-x2g8 — Status and result are obtained separately from the start

The broker must allow getting the status and result of a remote workflow by its identifier.
`startWorkflow` must complete with a start confirmation, and `runWorkflow` must wait for the
terminal result, using the same identifier and preserving the public result or error type. The
status must be read through `GET /internal/broker/v1/workflows/{workflowId}`, and the result through
`GET /internal/broker/v1/workflows/{workflowId}/result`. An unfinished result must respond with
`202 Accepted`, and a terminal one with `200 OK` and a typed envelope.

#### SC-d4p5 — Fetching the result again

A remote workflow has completed, after which the first result fetch lost its connection. A repeated
request with the same identifier returns the stored terminal result without starting the workflow
again.

### BR-r8m1 — A wait timeout does not cancel a remote workflow

Expiry of the wait deadline or temporary unavailability of the owner must not change the state of an
already accepted workflow. The caller must get its identifier and an unknown current outcome, which
allow it to continue fetching the result.

#### SC-v3k6 — The owner is unavailable during the wait

A workflow was accepted, and then the owner process restarted. The caller does not declare the
execution cancelled or failed, keeps its identifier, and gets the result after the owner recovers.

### BR-a6q9 — The API owner performs preliminary authorization

The API owner must perform the final policy check before the first durable acceptance of a command.
A worker must receive a verifiable minimal context, preserve tenant isolation, and apply mandatory
checks during execution and recovery. A worker assignment must not make it possible to bypass
command acceptance by the owner. A JWT, the full HTTP request, and unconfirmed permissions must not
be stored as DBOS input.

#### SC-j5c2 — The authorization context is spoofed

A caller passes a user context that is not confirmed by a trusted transport identity. The API owner
rejects acceptance before the job is enqueued and before any domain changes.

### BR-t9h4 — A remote child workflow preserves a deterministic identity

Starting a remote child workflow from a durable parent must use the parent ID and stable `stepId`
and `callId` according to the shared child workflow contract. Re-executing the parent body may
repeat the HTTP request but must not create a new child execution.

#### SC-g7n2 — The parent is recovered after a remote start

The parent workflow restarts after the remote child workflow has been accepted and before its result
is stored. The repeated invocation uses the same child workflow identifier, joins the existing
execution, and returns its result.

### BR-m2w5 — The logical DBOS application is separate from the executor instance

Replicas of compatible execution must use a consistent logical DBOS application identity and
different executor IDs. The application name must not be unique per replica or automatically change
the contract when the API and the worker are split. A shared system database is allowed only with
explicit queue ownership, restricted queue consumption, and a consistent execution version;
different application names by themselves must not be considered isolation.

#### SC-b8d3 — Different owners and replicas use a shared database

Core and Media use a shared system database, and Media has two worker replicas with different
executor IDs. A Media job is received by one compatible replica of its group. Core does not receive
this job on startup, queue discovery, or recovery.

### BR-q7vo — A direct command allows selecting a queue for an individual start

Invoking a `direct` command must allow selecting a registered queue whose executor loads the
command's service. Without a selected queue, the direct start must be preserved. The mandatory queue
of a `queued` command must not be overridden. An unknown queue, the absence of a compatible
executor, and a violation of the partition rules must be rejected before a new job is accepted. For
the `workflow` strategy, the invocation must specify the scope `global`, `organization`, or
`project`; the tenant scope must be derived from the verified context. The queue selection must not
be inherited by child invocations.

#### SC-q7v1 — A direct command is sent to a shared queue

The caller selects `bulk_operations` and the scope `project` for a direct command with a project in
the context. The API accepts the job, and a compatible worker executes it in the partition of this
command type and project. Another invocation without a selected queue is executed directly in the
API.

#### SC-q7v2 — An incompatible route or scope is rejected

The caller passes an unknown queue, a queue without an executor for the service, a missing scope, or
the scope `project` without an unambiguous project. The command is rejected before enqueueing and
before any domain changes. An attempt to change the mandatory queue of a `queued` command is also
rejected.

### BR-q7vr — Recovery and retries preserve the accepted route

The route of an individual start must be stored durably and protected against tampering together
with the arguments and authorization. Recovery must be performed only by a compatible executor of
the accepted route. A repeat with the same idempotent identity and content must return the original
execution, even if the caller selected a different allowed queue or the direct mode.

#### SC-q7v3 — A repeat selects a different mode

A direct command is accepted into a queue. A repeat of the same start without a selected queue
returns the same identifier and result; no local execution is created. Likewise, a repeat of a
direct start with a selected queue does not create a second job.

#### SC-q7v4 — Recovery on a foreign executor

A direct command accepted through a queue is being recovered. The assigned worker accepts its signed
route; an API-only runtime or another worker rejects the execution. Tampering with the queue in the
stored route without a valid signature is rejected before the body runs.
