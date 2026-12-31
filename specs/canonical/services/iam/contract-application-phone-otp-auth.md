---
id: "p7ot"
type: feature
title: Application user authentication with a one-time phone code
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
implementation:
  - services/iam/src/auth/authMethods.ts
  - services/iam/src/auth/AuthOperations.ts
  - services/iam/src/services/AuthDeliveryPort.ts
  - services/iam/src/infrastructure/notifications/ApplicationDeliveryAdapter.ts
  - services/iam/src/auth/auth.ts
  - services/iam/src/auth/authProofs.ts
  - services/iam/src/api/http/application-auth/applicationAuthHttpPlugin.ts
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthHeadlessController.ts
  - services/iam/src/auth/applicationOAuthPolicy.ts
  - services/iam/src/auth/applicationOAuthClaims.ts
tags:
  - application-auth
  - phone
  - otp
---

## Requirements

### BR-p7o1 — A verified phone creates a standalone identity

First registration must require an available application identity slot. An existing identity must
still be able to sign in at capacity.

When phone sign-up is allowed and capacity is available, successful verification of a one-time code
for a new number must create an application user with a verified phone and issue a session. The
email verification requirement must not block this result, and the technical email must not be
observable as the user's contact email, must not appear in OAuth claims and must not be treated as a
verified email. Phone uniqueness is local to the application realm. The confirmed identity and
application profile must both exist before a session is issued. Headless sign-in must reflect SMS
availability on the next request after a sender or provider change. Token exchange and logout must
not query SMS availability or suppress the phone method once delivery recovers. Only the application
server can submit the headless phone steps. Both platform issuers must reject phone code requests
with 404 before loading delivery configuration.

The phone step collects no name. The profile that it creates must have the first name `User` and no
last name until the user changes them. A later phone sign-in must keep the stored names.

#### SC-f2zy — Application phone sign-in stays independent

A user with a platform authenticator signs in to an application by phone. The application verifies
its own SMS code and never accepts a platform authenticator or backup code in its place.

#### SC-7zrg — Independent registrations by phone

The same number is confirmed in two application realms. Each sign-in reads its own profile. Neither
registration grants platform membership or operator status. A phone sign-in and a platform
invitation redemption use independent request limits, even when both requests come from the same
browser.

#### SC-p7o2 — Phone-only sign-up

The application server starts a headless transaction and requests a code for a new E.164 number.
Verification returns an authorization code. The server exchanges it with PKCE. The user has a
verified phone, and public data and claims omit the technical email. The phone step requires neither
a `verify_uri` nor an email verification link.

#### SC-p7n2 — Name of a phone-only user

A new user confirms a phone code. The profile has the first name `User` and no last name, and the
userinfo claims with the `profile` scope show the name `User`.

#### SC-i4ph — New and returning phones

At capacity a verified new phone creates neither identity nor session. A returning user can verify a
new code and sign in without consuming more capacity.

#### SC-s7ph — A phone sign-in leaves scoped evidence

A user verifies a code in the application realm. Security history identifies the phone method and
the resolved application without retaining the number, synthetic email or code.

### BR-p7o3 — The phone format is consistent between the API and storage

The API and the storage constraints must accept a single E.164 format: a `+` sign, a first digit
from `1` to `9` and six to fourteen subsequent digits. A value accepted by the API must not be
rejected on write because of a different storage regular expression.

#### SC-p7o4 — Writing a valid E.164 number

The number `+380504524260` passes the preliminary check, receives and confirms a code, and is then
stored without violating the phone format constraint.

### BR-p7o7 — A verified phone is passed in OAuth claims

UserInfo must require the active grant of the presenting access token. With the `profile` scope, the
userinfo and ID token of a user with a verified phone must contain `phone_number` in E.164 format
and `phone_number_verified: true`. An unverified phone and a request without the `profile` scope
must not produce these claims. For a phone-only user, the claims contain the phone and do not
contain the technical email, its verification flag, a name claim without a stored name or internal
realm and identity fields.

#### SC-p7o8 — Userinfo of a user signed in by phone

A new user signs in with a one-time code for the number `+380671234567`. The client application
requests userinfo with a token issued with the `openid profile email` scope and receives
`phone_number: "+380671234567"`, `phone_number_verified: true` and no email claims. A token of the
same user without the `profile` scope yields userinfo without the phone. Submitting the active
access JWT for revocation returns `unsupported_token_type` and leaves UserInfo available. After
grant revocation UserInfo returns 401 without phone or email claims.
