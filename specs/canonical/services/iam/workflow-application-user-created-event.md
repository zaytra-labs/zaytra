---
id: "5ahz"
type: feature
title: "`applicationUserCreatedEvent` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/ApplicationUserCreatedEventWorkflow.ts
  - services/iam/src/services/ApplicationUserLifecyclePort.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-ac01 — Application user creation is published after the identity is committed

The workflow must start only after the application user, or the first sign-in method belonging to it
in the application realm, has been successfully committed. The input must contain `applicationId`,
`applicationUserId` and `organizationId` of a single application realm. A failed registration, a
session created without a valid user, or an inconsistent tenant must not publish an event.

#### SC-ac11 — First sign-in method created

An application user and its first account or session are successfully committed in the application
realm. After the commit, the workflow starts with the identifiers of that application, user and
organization; the event does not become observable before the identity is committed.

#### SC-ac12 — User creation rolled back

The application user creation transaction is rolled back. The workflow does not start, and there is
no `applicationUserCreated` event for the unwritten identity.

#### SC-m8qa — Input with an inconsistent tenant is rejected

The input combines the `applicationUserId` of one application with the `applicationId` or
`organizationId` of another realm. The workflow ends with an explicit domain error before
`events.emit`, does not try to fix the tenant based on one of the identities, and does not publish
the event in any organization.

#### SC-i4ae — No creation event at capacity

The application user limit prevents the identity commit. No creation event or session exists.

### BR-ac02 — The creation event contains only a reference identity

The workflow must pass to `events.emit` an `applicationUserCreated` event with a payload of
`applicationId` and `applicationUserId`, the target `organizationId` as context, and the subject
`applicationUser:<applicationUserId>`. The source and default actor must be the `iam` service.
Email, phone, name, credentials, session and other PII or secrets must not be included in the event;
the consumer must obtain the current projection through the protected IAM API.

#### SC-ac13 — Publishing a minimal event

For a committed application user, an event is published with the exact application, user and
organization identifiers. The payload and metadata contain no email, phone, tokens, account or
session data.

### BR-ac03 — Repeating the same creation fact does not create a second event

The run identity and `emitKey` must be stable for a given application user, application and event
type. Repeated post-commit hooks, a repeated start, or recovery after a failure must join the same
execution and result in exactly one stored event. An `events.emit` error must leave the workflow
failed and retryable rather than confirming the publication.

#### SC-ac14 — Account and session report the same user

After registration, the account creation hook and the session creation hook pass the same
identifiers. Both calls observe a single durable execution, and the Events log contains one
`applicationUserCreated` event for this creation fact.

#### SC-ac15 — Failure during publication

Events temporarily cannot store the event. The workflow does not complete successfully; after
recovery, the same event identity is used and a single record is created without a duplicate.
