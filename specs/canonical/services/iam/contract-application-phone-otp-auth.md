---
id: "p7ot"
type: feature
title: Application user authentication with a one-time phone code
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/auth/auth.ts
  - services/iam/src/api/http/application-auth/applicationAuthHttpPlugin.ts
  - services/iam/src/auth/applicationOAuthClaims.ts
tags:
  - application-auth
  - phone
  - otp
---

## Requirements

### BR-p7o1 — A verified phone creates a standalone identity

When phone sign-up is allowed, successful verification of a one-time code for a new number must
create an application user with a verified phone and issue a session. The email verification
requirement must not block this result, and the technical email must not be observable as the user's
contact email, must not appear in OAuth claims and must not be treated as a verified email.

#### SC-p7o2 — Phone-only sign-up

A new user requests a code for an E.164 number and confirms a valid code. The response contains a
successful verification and a session, the user has a verified phone, and the public data and claims
do not contain the technical email and do not require following an email verification link.

### BR-p7o3 — The phone format is consistent between the API and storage

The API and the storage constraints must accept a single E.164 format: a `+` sign, a first digit
from `1` to `9` and six to fourteen subsequent digits. A value accepted by the API must not be
rejected on write because of a different storage regular expression.

#### SC-p7o4 — Writing a valid E.164 number

The number `+380504524260` passes the preliminary check, receives and confirms a code, and is then
stored without violating the phone format constraint.

### BR-p7o5 — A verified phone is linked to the current identity

A request with `updatePhoneNumber: true` must change the phone only for the user authenticated by a
valid session, and only after successful verification of the one-time code. The operation must not
create a second application user. If the original sign-in method requires a verified email, the
session for linking the phone may be issued only after such verification.

#### SC-p7o6 — Adding a phone to a user with a verified email

A user signs up with a password in an application that requires email verification, verifies the
email and signs in. Then they confirm a one-time code for a new phone with
`updatePhoneNumber: true`. The phone is added to the existing application user and stays verified,
and no new identity is created.

### BR-p7o7 — A verified phone is passed in OAuth claims

With the `profile` scope, the userinfo and ID token of a user with a verified phone must contain
`phone_number` in E.164 format and `phone_number_verified: true`. An unverified phone and a request
without the `profile` scope must not produce these claims. For a phone-only user, the claims contain
the phone and do not contain the technical email.

#### SC-p7o8 — Userinfo of a user signed in by phone

A new user signs in with a one-time code for the number `+380671234567`. The client application
requests userinfo with a token issued with the `openid profile email` scope and receives
`phone_number: "+380671234567"`, `phone_number_verified: true` and no email claims. A token of the
same user without the `profile` scope yields userinfo without the phone.
