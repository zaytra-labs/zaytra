---
id: "p6r4"
type: shared
title: Contract for local and remote broker workflow start
status: verified
owners:
  - service-runtime
  - dbos
includes:
  - spec: "d7q2"
    ref: "[[specs/canonical/shared/broker-http-transport]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
implementation:
  - packages/service-runtime/src/broker/dispatchIntegrationMutation.ts
  - services/iam/src/workflows/lifecycle/DispatchHoldGlobalWorkflow.ts
  - services/operations/src/workflows/dispatch-assignment-global/DispatchAssignmentGlobalWorkflow.ts
  - packages/service-runtime/src/broker/BrokerWorkflows.ts
  - packages/service-runtime/src/broker/__tests__/WorkflowExecution.spec.ts
  - services/media/src/kernel/Kernel.ts
  - services/media/src/context/types.ts
  - packages/workflow-runtime/src/workflow/decorators.ts
  - packages/workflow-runtime/src/registry/WorkflowResultUnavailableError.ts
  - packages/service-framework/src/declaration.ts
  - packages/cli/src/service-generation/analyze.ts
  - packages/cli/src/service-generation/validation.ts
  - packages/service-runtime/src/broker/ServiceBroker.ts
  - packages/service-runtime/src/broker/WorkflowAuthorization.ts
  - packages/service-runtime/src/broker/WorkflowReadAuthorization.ts
  - packages/service-runtime/src/decorators/Authorize.ts
  - packages/workflow-runtime/src/workflow/admission.ts
  - packages/workflow-runtime/src/core/executionContext.ts
  - packages/service-framework/src/context.ts
  - packages/service-framework/src/runtime.ts
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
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

For recoverable commands, admission must enforce the resource, partition and key strategy declared
by the owner. An unknown namespace or a caller-selected execution identity must fail before
enqueueing. The same rules apply to local and remote starts.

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

An integration retry after acknowledgement loss must reuse the permit and original mutation
identity. A changed payload must conflict before any capacity wait. An accepted mutation with a
durable business receipt must remain recoverable after workflow history retention.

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
allow it to continue fetching the result. A deadline set on a separate broker action must not cancel
the workflow or change its identity.

#### SC-v3k6 — The owner is unavailable during the wait

A workflow was accepted, and then the owner process restarted. The caller does not declare the
execution cancelled or failed, keeps its identifier, and gets the result after the owner recovers.

### BR-a6q9 — The API owner performs preliminary authorization

For a configured integration the API owner must classify the mutation from the authenticated service
and operation. It must dispatch through shared admission before enqueueing the aggregate mutation. A
caller-supplied mode, priority or hold source must not select this route. This also applies when the
caller is Billing running in the same process as IAM or Operations.

New tenant starts must observe live organization and project suspension, including internal
schedules. A tenant or app must not designate its own request as cleanup. Only the declared owner
may complete an admitted effect. A matching accepted execution must remain joinable.

The API owner must perform the final policy check before the first durable acceptance of a command.
The owner must bind the transport-verified calling service and deployment to the execution. A
service without user authorization must have an explicit grant for that operation and resource
scope. An account command must use the authenticated platform subject at instance scope. Tenant
authorization must match the organization and any selected project. Only IAM can admit an operator
command for its own instance. The command must carry the original Ops session and grant with a
positive assignment epoch. Tenant authority, customer callers, service-only grants and a selected
organization or project cannot enter this command. A denied check must prevent execution. An
unavailable check must remain distinguishable from a denial. The first line of a broker admission
denial must include the public reason together with `workflow:run` for local and remote starts. It
must not expose the input, credentials or internal exceptions.

The worker must verify the accepted route, caller, resource scope and any original authorization
before executing the body or compensation. User authorization must preserve the subject, mode,
session, admission time and the grant ID, scopes, expiry and expiry source. A worker assignment must
not make it possible to bypass command acceptance by the owner. A JWT, the full HTTP request, and
unconfirmed permissions must not be stored as DBOS input.

#### SC-j5c2 — The authorization context is spoofed

A caller passes a user context that is not confirmed by a trusted transport identity. The API owner
rejects acceptance before the job is enqueued and before any domain changes. The first error line
explains that verified workflow authorization is required.

#### SC-m0a1 — A service requests work outside its grant

The caller is authenticated for an organization operation. It requests an instance operation, or
passes an inconsistent organization or project. The owner rejects the request before acceptance. A
caller with no grant cannot use a user ID in the payload to obtain one.

#### SC-m0a2 — Authority cannot be confirmed

IAM cannot read the original grant. The API reports an unavailable check and accepts no new work.
After IAM recovers a closed grant is denied. A tenant session cannot enter as an operator.

### BR-t9h4 — A remote child workflow preserves a deterministic identity

Starting a remote child workflow from a durable parent must use the parent ID and stable `stepId`
and `callId` according to the shared child workflow contract. Re-executing the parent body may
repeat the HTTP request but must not create a new child execution. A child must preserve the
original authorization and scope while the broker binds the immediate calling service. A child must
receive its own command identity. The same bindings must govern result reads.

#### SC-g7n2 — The parent is recovered after a remote start

The parent workflow restarts after the remote child workflow has been accepted and before its result
is stored. The repeated invocation uses the same child workflow identifier, joins the existing
execution, and returns its result.

#### SC-m0a3 — Local and remote children restore the same authority

A workflow starts a child on a different worker. The child sees the same subject, session, mode,
grant, admission time and resource scope during execution and compensation. The source service is
the invoking parent service. A different caller, subject or deployment cannot read the result. The
same rules apply when the services run together.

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
rejected. Event dispatch and settlement use the declared scope pair. Adding event references cannot
replace that pair. Each delivery reference must belong to the invocation scope.

#### SC-q7v8 — Generated event delivery declarations

The service analyzer accepts an Events delivery workflow with event access and an event partition on
a workflow-partitioned queue using the declared ordering key. A different service cannot declare
event access. A different discriminator or an organization-only scope fails validation.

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
