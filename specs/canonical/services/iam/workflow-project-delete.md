---
id: "2rod"
type: feature
title: "`projectDelete` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
api:
  - Mutation.projectDelete
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/shared/command-application-recovery]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
implementation:
  - services/iam/src/services/lifecycle/commands.ts
  - services/iam/src/resolvers/admin/deletion.ts
  - services/iam/src/services/lifecycle/transitions.ts
  - services/iam/src/services/lifecycle/purge.ts
  - services/iam/src/workflows/lifecycle/PurgeTenantWorkflow.ts
  - services/iam/src/workflows/lifecycle/LifecycleWorkflow.ts
  - services/iam/src/workflows/CommandEffects.ts
  - services/iam/src/services/emitIamEvent.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/src/resolvers/admin/organizationContext.ts
  - services/iam/src/resolvers/admin/projectArguments.ts
  - services/iam/src/services/project/projectErrors.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/iam/src/workflows/mutationPolicies.ts
  - services/iam/src/workflows/mutationAuthorization.ts
  - services/iam/src/workflows/project-delete/ProjectDeleteWorkflow.ts
  - services/iam/src/services/project/projectLifecycleEvents.ts
  - services/iam/src/services/project/projectMedia.ts
  - services/iam/src/resolvers/admin/ProjectMutationResolver.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/services/commandAuthorization.ts
includes:
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - workflow
  - dbos
  - project
  - deletion
---

## Requirements

### BR-p8d4 — The public command is validated before the workflow starts

A new command must require a valid Project global ID, a nonempty durable command key and the trusted
administrative organization context. An invalid ID must return `INVALID_ID` for `projectId` before
starting work. Only a verified read of the caller's own existing receipt may proceed without a
selection. An instance Owner may use the separate Ops request with explicit organization, project
and exact project handle.

#### SC-k2f9 — Invalid global project ID

A corrupted or wrongly typed project ID returns a null project ID and `INVALID_ID`. No local state
or external dependency changes.

#### SC-r6c1 — The administrative organization context is missing

A signed-in user without an organization selection supplies a new key. The attempt fails with
`FORBIDDEN`. No workflow or cleanup starts.

### BR-d7k2 — Deleting a project is allowed only to an organization administrator

`projectDelete` must require the `admin` permission on the `org.projects` resource of the
organization from the command. The organization identifiers in the input, the stored workflow
context and the authorization context must define one tenant scope, and the user identifier must
determine the actor of the operation. A missing permission or an inconsistent context must end the
command before the project is changed and before any calls to Media or Events. The command must use
only the organization context and its permissions, even when a project is selected.

#### SC-h4m8 — User without administrative permission

A user calls `projectDelete` for an organization in which they do not have the `org.projects:admin`
permission. The operation is rejected, the project remains accessible, and the Media asset group,
IAM access and events are not changed.

#### SC-q9v3 — Inconsistent tenant context

The organization in the command differs from the organization of the stored context or the
authorization context. Execution is rejected before the first write, does not reveal data of another
tenant and does not start external cleanup.

#### SC-t6z2 — Unauthenticated delete command

A request without a verified user tries to delete a project. The operation is rejected as
`UNAUTHENTICATED` before the workflow starts, does not read or change tenant data and does not start
external cleanup.

### BR-f2n6 — Only a provisioned project of the target organization can enter recovery

A fresh request must target an accessible provisioned project of the specified organization. A
missing, foreign, purged or unconfirmed project must produce a safe `NOT_FOUND` after authorization.
The request must not occupy a foreign tenant's partition, call Media or publish a deletion. An
existing pending request must keep its original deadline.

#### SC-b5r1 — Project not found

The target does not exist in this organization. The returned `projectId` is null, a safe `NOT_FOUND`
is reported and no external effect starts.

#### SC-z8c4 — Project of another organization

The command uses the identifier of an existing project of another organization. For the current
tenant scope the project is treated as missing: the payload does not reveal its state, returns
`NOT_FOUND` and does not change the project or its dependencies. The owning organization's updates
and deletions use a separate partition from this request.

### BR-m6p9 — The request closes ordinary access atomically

The transition must enter `PENDING_DELETION` on the project partition, record the request, cutoff,
deadline and increased generation and close ordinary access immediately. It must preserve the
project identity, activity status, hold, Media, grants and capacity for recovery. Only purge may
release the slot, once, including for inactive projects.

#### SC-j3t7 — A pending project retains its resources

The project disappears from ordinary reads at the cutoff. Its roles, group, files and slot remain
intact. A timely restore recovers the original project.

#### SC-w1g5 — Concurrent deletion

Two requests race for a single project. Only one opens a recovery window. An identical key joins it.
No competing request can extend the deadline or start cleanup.

### BR-q6w8 — The selected or last project closes at request time

Pending deletion must immediately remove the project from selection even when it is the only one.
IAM must leave the organization accessible and must not automatically create, select or change
another project.

#### SC-f4a2 — The only project becomes pending

A user requests deletion of the last project. The project list is empty, the stale selection is
denied and the organization remains accessible without a project.

#### SC-c3j7 — The selected project becomes pending

A selected project enters recovery. It disappears immediately. Siblings remain selectable and no
replacement is selected automatically.

### BR-r4x8 — A local write error is not committed as a deletion

An unexpected database error must leave the transactional step and roll back both the deletion mark
and the DBOS checkpoint. It must not be converted into `NOT_FOUND` or a successful payload and must
not start the external steps.

#### SC-a7d2 — Failure while setting the deletion mark

The database rejects the project update. The project remains accessible, there are no Media calls,
no event is published, and the workflow ends with an operational error with the possibility of a
durable retry.

### BR-k9s3 — The purge claim precedes direct Media cleanup

Only a due, claimed purge may remove the project's Media group with `media.deleteAssetGroup` and
then unlink `project/project/<projectId>` through `media.entityDeleted`. Both steps must complete
before final local removal and publication of `projectDeleted`.

#### SC-e5u8 — Full cleanup

Access closes on request. The group and external references remain until a due purge removes the
group, drains the files and unlinks the references. Events then accepts the deletion.

#### SC-c2y6 — Media cleanup fails

Media is unavailable. The project and its roles stay inaccessible and publication waits for
successful cleanup.

### BR-e2b6 — Deletion affects only the project's own Media resources

Cleanup must use the deleted project's internal ID. Other owners' groups and references must stay
intact, including those of a new project with the same slug.

#### SC-r9u4 — Deleting a project with files

The workflow removes the project's asset group and unlinks its references to other files. Another
project's files remain accessible.

### BR-t7m3 — Project access closes before its domain is removed

The request must make existing permissions ineffective for ordinary access and block new grants.
Purge must remove only that project's roles, permissions and assignments in one transaction with its
final deletion mark. Membership, organization roles and siblings must stay unchanged.

#### SC-j4n9 — Project roles survive until purge

System and custom roles still exist after the cutoff. Purge removes all grants, permissions and
roles in the exact project domain.

#### SC-z2f6 — Isolation of a neighboring project's access

A member has access to two projects. Deletion of one leaves the other assignment and organization
membership intact.

#### SC-n8f4 — Access deletion fails

Failure to remove a role rolls back the final local release. The project stays closed. Acknowledged
Media cleanup is retained and publication waits for a successful retry.

### BR-h5v2 — Repeated cleanup preserves the closed state

During purge Media must treat a missing group or an already unlinked entity as successful cleanup.
No retried effect may change the state of a replacement project.

#### SC-m4q7 — No group exists

The group has already been removed. The workflow still notifies Media of the deleted entity.

#### SC-d1x8 — Repeating completed cleanup

A repeated closure for the same internal ID succeeds without affecting the replacement project that
now uses its former slug.

### BR-v3h7 — External failures never restore a project

The purge must preserve its irreversible claim and completed steps across failures. Final completion
must wait for Media closure and event publication.

#### SC-p6k1 — Resumption between external steps

The worker stops after Media cleanup. The parent organization closes before the worker restarts.
Resumption publishes a single event without recreating the project or repeating its local deletion
or Media cleanup.

#### SC-g4m9 — Unrecoverable external error

The workflow exhausts its retries after commit. Its failure is observable and ordinary reads still
exclude the deleted project.

### BR-y7q2 — The deletion event contains the tenant and a safe audit envelope

After purge cleanup completes, the workflow must durably publish exactly one `projectDeleted` event.
The payload must contain `projectId`, `organizationId` and an `aggregate-mutation` audit envelope of
version `1` for the `projectDelete` command: action `DELETE`, an aggregate of type Project and one
`projectDelete` operation at position `0` targeting the deleted project. The `project` change must
have kind `REMOVE`, and the previous value must have the `OMITTED` state. The event context must
identify the owning organization. The subject, payload and audit must identify the same deleted
project. The actor is included only when a `userId` is present, and `emitKey` equals
`project:<projectId>`.

Only an applied deletion must allocate a project audit sequence. Later Media cleanup may resolve the
original organization by project ID even after the project has closed.

#### SC-t5b8 — Publishing the deletion event

All mandatory cleanup steps are complete. Events receives one `projectDeleted` for the project
subject with the correct tenant context and actor, and the audit envelope describes the deletion
without revealing the previous state of the project.

#### SC-l2r6 — Event publishing failure

Media and IAM cleanup is complete, but publishing temporarily fails. Resumption uses the same
workflow-derived identity, does not repeat the cleanup and results in a single event without
restoring the project.

### BR-c8w5 — A successful request returns a pending receipt

Request success must return the project global ID in `projectId`, `PENDING_DELETION`, request ID,
cutoff, deadline, lifecycle generation and empty `userErrors`. The request must not wait for the
purge. A rejected request must return a null project ID and a safe error.

#### SC-u6a3 — Successful request payload

The project is inaccessible and its request has a 30-day window. The payload identifies the same
project. No final deletion event exists.

### BR-a4n6 — Purge completion is independent of event consumers

Purge must await local release, all direct Media work and durable publication of one
`projectDeleted`. Delivery to subscribers must proceed independently with observable retries.
Subscriber failures must never repeat direct cleanup or restore the project.

#### SC-e7r2 — Purge finishes before consumers

Events durably accepts the deletion. Subscribed consumers have not yet processed it. Purge can
finish while delivery remains observable and retryable.

#### SC-v8j3 — Failed downstream cleanup

One consumer exhausted the allowed attempts to process `projectDeleted`. The completed Project
workflow is not reopened and the project is not restored; the failed delivery keeps the tenant,
event ID, consumer and reason for diagnostics and a controlled restart.

### BR-n2c9 — Deletion errors do not reveal internal or foreign data

Expected API errors must use stable codes and safe field paths. Operational errors of the workflow
and external dependencies must not include in the client response a stack trace, SQL, internal
addresses, credentials, tokens or the project profile. The error for a missing project and for a
project of another tenant must not make it possible to distinguish their existence or state.

#### SC-y5g4 — Safe response on an infrastructure error

The database or an external service returns an error with internal technical details. The client
receives a safe operational error without secrets, a stack trace or the project profile; the full
diagnostic details remain only in protected logs and traces with the workflow identity.

### BR-s1e4 — Durable command keys survive selection and history changes

IAM must bind `commandKey` to the verified caller, instance, organization, explicit project and
operation. A reauthorized repeat must preserve the outcome under BR-rb06 across selection changes
and history expiry. Different input under the same scoped key must conflict. A fresh command must
require current authority. No repeat may duplicate cleanup or publication.

#### SC-x9n7 — Retry after selection closes

The caller retries the same key after leaving the project and receives the same pending request. The
cutoff and generation are unchanged.

#### SC-f3v8 — Retry after history expiry

A retry with the same key days later still identifies the same request. After purge it receives the
terminal outcome with no new work. A different command cannot bring the project back.

### BR-mpc7 — Wait for Media to finish draining the project

During purge IAM must durably wait while Media returns `MEDIA_CLOSING`. The project remains closed
to writes. IAM may publish `projectDeleted` only after successful closure and removal of the
project's remaining external references. Organization deletion must follow the same ordering for its
projects.

#### SC-mpc7 — Owner closure spans multiple batches

A project has more than one batch of files. The first call completes a batch and reports pending
closure. IAM resumes the same operation after a delay. A restart during the wait neither recreates
the group nor publishes an early project deletion.

#### SC-mpc9 — Another service still references a project file

A file of the closing project is attached to an entity of another service. Media releases the
reference together with the file, publishes the permanent deletion for that service to clean up, and
closure completes without waiting for the other service.

### BR-pd47 — Wait for Media to finish a closed owner

Purge must wait durably between cleanup attempts with a delay increasing from two to thirty seconds.
An active removal or a fatal storage rejection must leave the project closed to writes and pending
cleanup until the operation completes or an operator confirms repair.

#### SC-pd47 — A repaired rejection resumes closure

A storage rejection prevents completion. Repair acknowledges only the exact affected file,
generation and failure time. The claimed purge retries without reopening the project.
