---
id: "ia8n"
type: contract
title: Application realm authentication notifications
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
implementation:
  - services/iam/src/auth/applicationAuthEmailLinks.ts
  - services/iam/src/auth/AuthRealmFactory.ts
  - services/iam/src/auth/authMethods.ts
  - services/iam/src/services/AuthDeliveryPort.ts
  - services/iam/src/notifications/definitions.ts
  - services/iam/src/infrastructure/notifications/NotificationsSender.ts
  - services/iam/src/infrastructure/notifications/ApplicationDeliveryAdapter.ts
  - services/iam/src/auth/applicationAuthConfiguration.ts
tags:
  - application-auth
  - notifications
---

## Requirements

### BR-ia1s — IAM declares authentication notification definitions

IAM must declare the definitions `iam.auth.email_verification`, `iam.auth.login_code` and
`iam.auth.password_reset` for the `USER` audience in its runtime declaration and send only these
through Notifications. IAM must supply a protected reference for the verification link, reset link
or six-digit code. Only the selected transport can receive the actual value. SMS and email login
codes must use a single definition with an explicitly selected channel. IAM must reject a
verification or reset link without a signed headless continuation for the same issuer.

#### SC-f2zw — Authenticator codes stay outside delivery

A platform user sets up an authenticator and signs in with it. IAM sends no authenticator key,
time-based code or recovery code through an application notification channel.

#### SC-ia2k — A social sign-up supplies an unverified email

An application with email verification enabled accepts a new Facebook user. IAM delivers one
verification message to the unverified address. IAM withholds the authorization code until the user
verifies the address and signs in again. Opening the signed email link verifies the address and
returns the user to the validated `verify_uri` with `email_verified=true`. A second visit returns
`error=invalid_token`.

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
profile. When resolving a sender, IAM must verify that the project belongs to the application's
organization and that neither has been deleted. IAM must use the resolved project ID for
notification delivery regardless of the letter case of the UUID in the profile. A configured profile
alone does not establish channel availability. A verified address replacement requires an active
email route before IAM changes the pending address or queues a message.

#### SC-ia2d — Sender UUID with uppercase letters

An active application's delivery profile contains the uppercase UUID of its project. Email and SMS
use the same canonical project ID as a profile with the lowercase UUID.

#### SC-ia2c — Deleted or foreign sender

The profile names a project that has been deleted or belongs to another organization. The
application cannot use it to enqueue email or SMS. When resolving a new runtime, IAM hides methods
that depend on the missing sender from the headless configuration. If the sender or an email or SMS
provider becomes unavailable or returns, the next configuration reflects the change on their next
resolution even when the realm configuration is unchanged. Signing key retrieval, token exchange,
revocation, introspection and user information requests work independently of notification provider
discovery.

#### SC-ia2a — Realm without a sender

The realm has no delivery profile. A request for an SMS login code does not enqueue a notification,
and SMS login availability for the application is not confirmed.

#### SC-ia2b — Invalid sender identity

An administrator saves a delivery profile with the `notifications` transport and sender identity
`project`. The operation fails with a validation error on the `senderIdentity` field, and the
profile is not changed.
