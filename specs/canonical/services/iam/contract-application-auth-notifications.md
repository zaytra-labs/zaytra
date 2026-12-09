---
id: "ia8n"
type: contract
title: Application realm authentication notifications
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/notifications/definitions.ts
  - services/iam/src/infrastructure/notifications/NotificationsSender.ts
  - services/iam/src/auth/applicationAuthConfiguration.ts
tags:
  - application-auth
  - notifications
---

## Requirements

### BR-ia1s — IAM declares authentication notification definitions

IAM must declare the definitions `iam.auth.email_verification`, `iam.auth.login_code` and
`iam.auth.password_reset` for the `USER` audience in its runtime declaration and send only these
through Notifications. The email verification and password reset links are passed as URLs, the login
code as six digits; the SMS and email login codes use a single definition with an explicitly
selected channel.

#### SC-ia1a — Phone login code

An application user requests a login code for a phone number. IAM enqueues `iam.auth.login_code` for
the SMS channel only, and the message contains the code and the name of the sender project.

### BR-ia2v — The sender is defined by the realm delivery profile

IAM must send realm messages through Notifications only for an active application whose delivery
profile has the `notifications` transport and whose sender identity is the ID of the project on
whose behalf the messages are sent. The owner type and owner ID of a service-linked application must
not determine the sender project. A profile with the `notifications` transport must be rejected if
the sender identity is not a project ID or the templates differ from the IAM definitions for the
corresponding purposes. Bootstrapping a service-linked application does not create a delivery
profile.

#### SC-ia2a — Realm without a sender

The realm has no delivery profile. A request for an SMS login code does not enqueue a notification,
and SMS login availability for the application is not confirmed.

#### SC-ia2b — Invalid sender identity

An administrator saves a delivery profile with the `notifications` transport and sender identity
`project`. The operation fails with a validation error on the `senderIdentity` field, and the
profile is not changed.
