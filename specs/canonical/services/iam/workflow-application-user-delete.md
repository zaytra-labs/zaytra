---
id: "3qs5"
type: feature
title: "`applicationUserDelete` workflow"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/application-user-delete/ApplicationUserDeleteWorkflow.ts
  # deleteServiceLinkedApplicationUser broker action
  - services/iam/src/actions/index.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-ad01 — One workflow deletes the user and publishes the deletion

A service that owns a linked application must delete its users only through the
`applicationUserDelete` workflow. One transactional step must delete the user of the exact
application with the related authentication data and store the moment of the deletion. The same
workflow must publish `applicationUserDeleted` after that step. A rolled-back deletion and a user
that the application does not have must not publish the event. The deletion and other changes of the
application must run one after another.

#### SC-ad11 — Identity deleted

IAM deletes the application user and the related authentication data within the bounds of its
application. After the commit, the same workflow publishes the event with the stored identifiers and
the moment of deletion, even though the user can no longer be read.

#### SC-ad12 — Deletion rolled back

The application user deletion transaction fails and is rolled back. The user remains available, and
there is no `applicationUserDeleted` event.

#### SC-c4wy — The user belongs to another application

A service names its own application and a user of another application. The command reports that
nothing was deleted. The user of the other application remains, and there is no event.

### BR-ad02 — The marker event does not expose deleted data

The workflow must pass to `events.emit` an `applicationUserDeleted` event with `applicationId`,
`applicationUserId` and `deletedAt`, the target organization as context, and the deleted application
user as subject. `source` and the default `actor` must be `iam`. The event must not contain email,
phone, profile, sign-in data, session data or a snapshot of the deleted record.

#### SC-ad13 — Publishing the deletion marker

After the deletion, Events stores the application and user identifiers, `deletedAt` and the
organization context. A consumer can close the related projection by identifier without receiving
the deleted `PII`.

### BR-ad03 — Repeating a deletion keeps a single marker

The request ID, the application, the user and the calling service must identify the deletion
command. The event identity must be derived from that command. A repeated command, recovery or
redelivery must return the outcome of the first execution and must not create a second marker. An
Events error must leave the command failed. Its repeat with the same request ID must publish the
stored fact without another deletion. A purge of the organization must wait until the event of a
committed deletion is published.

#### SC-ad14 — Retry after the original record is gone

The application user has already been deleted, and the first publication attempt ended with an
error. The service repeats the command. The retry does not read the deleted record, uses the stored
moment of deletion and publishes one event.

#### SC-ad15 — Simultaneous commands

A service sends the same deletion command twice at the same time. Both calls join one execution and
report the deletion, and consumers receive one deletion marker.

#### SC-ad16 — The deletion command is repeated

A service deletes a user of its linked application and repeats the command with the same request ID.
Both answers report the deletion. The Events log contains one `applicationUserDeleted` event with
the moment of the committed deletion.

#### SC-ad18 — An organization is purged before the event

A user is deleted, and the event is not published yet. The purge of the organization does not finish
until the publication is confirmed.

### BR-ad04 — The deletion has evidence in Audit

Audit must confirm the attempt before the deletion starts. The workflow must report the result in a
separate step after the commit. Both records must name the calling service, the application and the
request, and must contain neither the user's data nor the plain user ID. A deletion without a
confirmed result must remain visible as unknown.

#### SC-ad17 — Audit does not confirm the attempt

Audit is unavailable when a service asks for a deletion. The command fails, and the user remains
available. When Audit is available again, the repeated command deletes the user and leaves one
attempt with one result.
