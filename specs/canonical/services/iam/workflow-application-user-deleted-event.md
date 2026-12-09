---
id: "3qs5"
type: feature
title: "`applicationUserDeletedEvent` workflow"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/ApplicationUserCreatedEventWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-ad01 — Application user deletion is published after the commit

The workflow must start only after a user has been successfully deleted in a specific application
realm. `applicationId`, `applicationUserId` and `organizationId` must belong to the same
organization realm, and `deletedAt` must record the moment of deletion. A rolled-back or not-found
deletion must not publish `applicationUserDeleted`.

#### SC-ad11 — Identity deleted

IAM deletes the application user and the related authentication data within the bounds of its
application. After the commit, the workflow starts with the stored identifiers and the moment of
deletion, even though the user can no longer be read.

#### SC-ad12 — Deletion rolled back

The application user deletion transaction fails and is rolled back. The user remains available, and
there is no `applicationUserDeleted` event.

#### SC-c4wy — The deletion marker has a consistent tenant and time

The post-commit input has a missing `deletedAt` or combines identifiers from different application
realms. The workflow returns an explicit error before `events.emit`, does not read the already
deleted record to guess values, and does not create a partial marker.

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

The same post-commit deletion fact must have a stable workflow and event identity that includes the
exact application, user and `deletedAt` of the committed transition. A repeated call, recovery or
redelivery must not create a second marker. An Events error must leave the workflow failed and
retryable with the stored identifiers, even if the original application user record no longer
exists.

#### SC-ad14 — Retry after the original record is gone

The application user has already been deleted, and the first publication attempt ended with a
transient error. The retry does not read the deleted record, uses the stored input and publishes one
event.

#### SC-ad15 — Duplicate post-commit call

The same deletion fact is passed to the lifecycle channel twice. Both calls converge on one
`eventId`, and consumers receive one deletion marker.
