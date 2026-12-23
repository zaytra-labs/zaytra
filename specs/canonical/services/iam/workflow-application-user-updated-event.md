---
id: "4jbg"
type: feature
title: "`applicationUserUpdatedEvent` workflow"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/ApplicationUserCreatedEventWorkflow.ts
  - services/iam/src/services/ApplicationUserLifecyclePort.ts
  - services/iam/src/repositories/user/AuthUserRepository.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-au01 — A change to the public projection is published after the commit

The workflow must start after at least one field of the public application-user projection has been
successfully changed. `changedFields` must contain only unique values of `email`, `emailVerified`,
`firstName`, `lastName`, `phoneNumber` and `phoneNumberVerified` and must be canonicalized into the
listed order before the event identity is computed. `updatedAt` must be the moment of the committed
change. An empty list, an unknown field, a repeated field, an inconsistent tenant or a missing
`updatedAt` must end the workflow with an explicit error without `events.emit`. A change to
credentials, sessions or other internal fields that does not change this projection must not produce
`applicationUserUpdated`. A write that stores the same names, phone or verification flag again must
not publish an event, and a write of several fields must list only those whose value changed. A new
email must always list both `email` and `emailVerified`, because the flag then describes another
address.

#### SC-au11 — Email and its verification flag changed

After the new email and `emailVerified` are committed, the workflow starts with both field names and
the moment of the change. The event becomes available only after the updated identity is committed.

#### SC-au12 — Only the internal sign-in state changed

An internal credential or session of the application user is changed without changing the public
projection. The `applicationUserUpdated` event is not published.

#### SC-au16 — A profile write changes one name or none

The user saves the profile with the same first name and a new last name. The event lists only
`lastName`. The user saves the same names again. The request succeeds and publishes no event.

#### SC-r7gx — Corrupted changedFields rejected

The post-commit input contains an empty list, an unknown name or a repeated field. The workflow
returns an explicit error before publication and does not create an event from a valid subset of the
corrupted list.

### BR-au02 — The update event is a signal for safe hydration

The workflow must pass to `events.emit` an `applicationUserUpdated` event with `applicationId`,
`applicationUserId`, the canonical `changedFields` list and `updatedAt` from the input. The context
must contain `organizationId`, the subject must point to the application user, and the source and
default actor must point to `iam`. New and previous values of PII, credentials and session data must
not be included in the event.

#### SC-au13 — The consumer receives only the fact of the change

The application user's email is changed. The event lists the `email` field and `updatedAt` but does
not contain the previous or new address; an authorized consumer reads the current projection through
IAM.

### BR-au03 — Each separate update fact has a stable identity

Repeating the same input with the same application, user, `changedFields` and `updatedAt` must reuse
one execution and one event. Two consecutively committed updates with different moments or field
sets must create two orderable events for the same subject. A publication error must not lose the
committed change fact or turn into a successful result.

#### SC-au14 — Redelivery of the same update

The same post-commit update fact is passed again. Events stores one event with the same event ID,
payload and sequence.

#### SC-v6mp — Field order does not change the event identity

The same post-commit fact is redelivered with the lists `[firstName, email]` and
`[email, firstName]` with the same application, user and `updatedAt`. Both inputs are canonicalized
to `[email, firstName]`, join the same execution and create one event.

#### SC-au15 — Two consecutive updates

First the name and then the phone of the application user are changed. The workflows publish two
events with different `updatedAt` values and consecutive subject sequence values, preserving the
commit order.
