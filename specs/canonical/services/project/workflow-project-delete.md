---
id: "2rod"
type: feature
title: "`projectDelete` workflow"
status: draft
service: project
owners:
  - project
parent: "[[specs/canonical/services/project/index]]"
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
api:
  - ProjectMutation.projectDelete
implementation:
  - services/project/src/workflows/project-delete/ProjectDeleteWorkflow.ts
includes:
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

The API must accept `projectId` only as a valid global ID of a Project entity and must take
`organizationId` from the trusted administrative context. An invalid ID format or a global ID of
another type must return `INVALID_ID` for `projectId`. A missing administrative organization context
must return `FORBIDDEN`. Such errors must not start the workflow, read the project or call Media,
IAM and Events.

#### SC-k2f9 — Invalid global project ID

The command contains a corrupted global ID or a global ID of an entity of another type. The payload
contains `deletedProjectId: null` and `INVALID_ID` at the path `projectId`; the local state and
external dependencies are not changed.

#### SC-r6c1 — The administrative organization context is missing

An authenticated request contains no trusted organization context. The payload contains
`deletedProjectId: null` and `FORBIDDEN`, and neither the workflow nor external cleanup is started.

### BR-d7k2 — Deleting a project is allowed only to an organization administrator

`projectDelete` must require the `admin` permission on the `org.projects` resource of the
organization from the command. The organization identifiers in the input, the stored workflow
context and the authorization context must define one tenant scope, and the user identifier must
determine the actor of the operation. A missing permission or an inconsistent context must end the
command before the project is changed and before any calls to Media, IAM or Events.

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

### BR-f2n6 — Only an accessible project of the target organization is deleted

Before writing, the workflow must check that a non-deleted project with the passed `projectId` and
`organizationId` exists. If the project is missing, already deleted or belongs to another
organization, the result must contain `deletedProjectId: null` and a `NOT_FOUND` error for
`projectId`. Such a result must not start Media, IAM or Events.

#### SC-b5r1 — Project not found

The command specifies a missing or already deleted project. `NOT_FOUND` is returned for `projectId`,
`deletedProjectId` is `null`, external dependencies are not called and the `projectDeleted` event is
not published.

#### SC-z8c4 — Project of another organization

The command uses the identifier of an existing project of another organization. For the current
tenant scope the project is treated as missing: the payload does not reveal its state, returns
`NOT_FOUND` and does not change the project or its dependencies.

### BR-m6p9 — Local deletion is an atomic soft delete

Deletion must, in one local transaction, set `deletedAt` and update `updatedAt` only for a
not-yet-deleted project with matching `projectId` and `organizationId`. After the commit, the
project must not be accessible through regular queries that use only non-deleted records. Related
local data must not be physically deleted by this workflow.

#### SC-j3t7 — Successful soft delete

An existing project of the target organization is deleted. After the local commit, a regular read of
the project returns resource-not-found, the physical record keeps the deletion mark, and the
workflow continues cleaning up external dependencies with the same `projectId`.

#### SC-v6p2 — Local dependent data is kept as history

The project has locales, settings and other local records linked to its internal ID. The soft delete
changes only the lifecycle fields of the Project and does not physically cascade-delete them;
regular tenant queries do not return this data through the deleted project.

#### SC-w1g5 — Concurrent deletion

Two executions try to delete the same project. Only one of them changes the non-deleted record; the
execution that did not obtain the identifier of the deleted record returns `NOT_FOUND` and does not
start a repeated external cleanup or a second event.

### BR-q6w8 — Deletion does not depend on the number of projects in the organization

An authorized command must delete the target project regardless of whether it is the selected one,
the only one or one of several projects in the organization. The workflow must not automatically
select, create or change another project. After the only project is deleted, the organization may
have an empty project list; a previous current-project context must not make the deleted project
accessible.

#### SC-f4a2 — Deleting the only project

The organization contains one project, and the administrator successfully deletes it. The
organization's list of accessible projects becomes empty, neither a regular read nor the previous
current-project context resolves the project, and no replacement project is created.

#### SC-c3j7 — Deleting the selected project when others exist

The organization contains several projects, one of which is selected in the current context. Only
the selected project is deleted; the other projects are not changed and none of them is
automatically assigned as the new current project.

### BR-r4x8 — A local write error is not committed as a deletion

An unexpected database error must leave the transactional step and roll back both the deletion mark
and the DBOS checkpoint. It must not be converted into `NOT_FOUND` or a successful payload and must
not start the external steps.

#### SC-a7d2 — Failure while setting the deletion mark

The database rejects the project update. The project remains accessible, there are no Media and IAM
calls, no event is published, and the workflow ends with an operational error with the possibility
of a durable retry.

### BR-k9s3 — External cleanup runs after the local commit and in a defined order

After a successful soft delete, the workflow must sequentially: delete the Media asset group with
`ownerType: project` and `ownerId: projectId`; notify Media about the deletion of the entity
reference `project/project/projectId`; delete the project access in IAM for the same
`organizationId` and `projectId`; and only then publish `projectDeleted`. The next step must not
start before the previous one has completed successfully.

#### SC-e5u8 — Full cleanup of a deleted project

The local deletion is committed. Media no longer contains the project-owned asset group and receives
the notification about the deleted entity, IAM deletes the project access, after which
`projectDeleted` is published.

#### SC-c2y6 — Media asset group deletion error

Media returns `userErrors` when deleting the asset group. The workflow ends with an error and
retries this durable step; the entity deletion notification, IAM cleanup and the event are not
executed until it succeeds, and the locally deleted project is not restored.

#### SC-u3p7 — Error notifying Media about the deleted entity

The asset group has already been successfully deleted, but Media cannot delete the back-references
of the entity `project/project/projectId`. The workflow must treat the step as failed, must not
start IAM cleanup and must not publish the event until a successful retry; the error must not be
converted into a successful zero result, and the completed asset group deletion must not be
repeated.

#### SC-n8f4 — IAM cleanup error

Both Media steps have completed, but IAM does not confirm the access deletion. The workflow does not
publish the event and does not return a successful payload until a successful IAM retry; the already
completed Media steps are not executed again, and the soft delete is not compensated.

### BR-e2b6 — Media distinguishes file ownership from references of a deleted project

Deleting the project asset group must delete only the group with `ownerType: project` and
`ownerId: projectId` and the Media resources it owns according to the Media lifecycle. The
subsequent entity deletion notification must delete all back-references with entity
`project/project/projectId`. A file or asset group of another owner that merely referred to the
project must not be deleted along with that reference.

#### SC-r9u4 — Deleting project-owned Media resources

The project asset group contains files it owns. After the deletion step, the group and its owned
Media resources are no longer accessible, while groups and files of other owners remain unchanged.

#### SC-w5c8 — Detaching a shared file

A file belongs to another entity but has a back-reference to the Project being deleted. The entity
deletion notification deletes only the `project/project/projectId` reference; the file itself, its
owner and the other references are kept.

### BR-t7m3 — IAM deletes only the project-domain access of the target tenant

IAM cleanup must delete the project domain roles, their policies and user assignments for the domain
`project:<projectId>` only within the `organizationId` of the command. User membership in the
organization, organization roles and access to other projects must not change. After a successful
cleanup, no former user must be authorized through the deleted project domain.

#### SC-j4n9 — Deleting project roles and assignments

The project domain contains roles, policies and assignments of several users. After cleanup they are
absent and authorization in this domain is denied, but the same users keep their membership and the
organization permissions not related to the deleted project.

#### SC-z2f6 — Isolation of a neighboring project's access

One user has roles in the project being deleted and in a neighboring project of the same
organization. Cleanup deletes only the assignments of the deleted project's domain; the user's
access to the neighboring project remains unchanged.

### BR-h5v2 — Each cleanup step is idempotent

Deleting the Media asset group, deleting Media back-references and deleting IAM access must allow
retries with the same tenant and `projectId`. An already missing target link must be treated as
successfully cleaned up, not as a business error. A retry must not affect an asset group,
back-reference, role, policy or assignment of another owner, entity or tenant.

#### SC-m4q7 — Links are already absent before cleanup starts

The project has no asset group, Media back-references or IAM project-domain access. Each
corresponding step completes as a successful no-op, the workflow reaches a single publication of
`projectDeleted`, and data of other projects is not changed.

#### SC-d1x8 — Retry of a completed cleanup action

An external system receives an equivalent command again after the target link has already been
deleted. The retry confirms the reached state without creating a new link, a not-found error or
changes to resources of another tenant.

### BR-v3h7 — An external cleanup error does not restore the project

After the local deletion is committed, a Media, IAM or Events error must leave the project deleted
and keep the progress of completed durable steps. The workflow must not report full success until
all mandatory steps are complete and must not re-create the project as compensation.

#### SC-p6k1 — Resumption between external steps

The workflow stops after the Media notification but before IAM cleanup. On resumption, the local
transaction and the completed Media calls are not repeated; execution continues with IAM and ends
with a single event publication.

#### SC-g4m9 — Unrecoverable external error

A mandatory external step does not complete after the allowed retries. The workflow returns an
operational error instead of a successful payload, the project remains soft-deleted, and the saved
progress makes it possible to diagnose and continue the cleanup.

### BR-y7q2 — The deletion event contains the tenant and a safe audit envelope

After cleanup completes, the workflow must durably publish exactly one `projectDeleted` event. The
payload must contain `projectId`, `organizationId` and an `aggregate-mutation` audit envelope of
version `1` for the `projectDelete` command: action `DELETE`, an aggregate of type Project and one
`projectDelete` operation at position `0` targeting the deleted project. The `project` change must
have kind `REMOVE`, and the previous value must have the `OMITTED` state. Context and subject must
relate to the same organization and project; the actor is included only when a `userId` is present,
and `emitKey` equals `project:<projectId>`.

#### SC-t5b8 — Publishing the deletion event

All mandatory cleanup steps are complete. Events receives one `projectDeleted` for the project
subject with the correct tenant context and actor, and the audit envelope describes the deletion
without revealing the previous state of the project.

#### SC-l2r6 — Event publishing failure

Media and IAM cleanup is complete, but publishing temporarily fails. Resumption uses the same
workflow-derived identity, does not repeat the cleanup and results in a single event without
restoring the project.

### BR-c8w5 — A successful result is returned only after full cleanup

A successful result must contain the internal identifier of the deleted project in
`deletedProjectId` and empty `userErrors` only after the local deletion, all external steps and the
event publication. The API must convert it into a global Project ID. When the project is missing,
`deletedProjectId` must be `null`; an infrastructure error must not be disguised as a business
error.

#### SC-u6a3 — Successful deletion payload

Deletion and cleanup are fully complete. The payload contains the global ID of the deleted Project
and an empty `userErrors` list; the project is no longer accessible for regular reads.

### BR-a4n6 — Project success is separated from asynchronous cleanup by event consumers

A successful `projectDelete` must mean that the local deletion, the direct Media and IAM cleanup and
the durable commit of the single `projectDeleted` are complete. The command must not wait for
consumers to process the event. Events must independently deliver the event to each subscribed
consumer until acknowledgement or until an explicit observable state of failed delivery. A consumer
error after successful publication must not restore the project, repeat the direct Project cleanup
or change the successful payload of the original command.

#### SC-e7r2 — Success before consumers complete

Events has durably saved `projectDeleted`, but the subscribed consumers have not yet processed the
delivery. `projectDelete` returns a successful payload, the project remains deleted, and the
unfinished processing remains observable and is retried independently.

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

### BR-s1e4 — Repeating the delete command does not duplicate side effects

The API must start `projectDelete` with time-based idempotency by organization, `projectId`, the
operation `projectDelete`, the content `{ projectId }`, `requestTimestamp` and a 5000-millisecond
window, and executions for one project must be serialized by one queue partition. Repeating an
equivalent command in the same idempotency window must receive the stored result of one workflow
without a repeated local write, Media and IAM cleanup or an additional event. A new command outside
the window must observe the already deleted project as `NOT_FOUND`.

#### SC-x9n7 — Retry in one window

One delete command is redelivered within a 5-second window. Both deliveries receive the result of
one execution; the deletion mark, each external effect and the event exist in a single instance.

#### SC-f3v8 — Retry after the idempotency window

After a successful deletion, the same command arrives outside the window. It is processed as a new
command, returns `NOT_FOUND` and does not repeat Media, IAM or Events.
