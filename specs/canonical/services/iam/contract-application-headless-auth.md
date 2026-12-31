---
id: "k4hd"
type: contract
title: Headless application user authentication for a server-side web client
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-application-phone-otp-auth]]"
related_adrs:
  - "[[specs/docs/adrs/iam-headless-application-auth]]"
api:
  - exchangeApplicationOAuthToken
  - introspectApplicationOAuthToken
  - revokeApplicationOAuthToken
  - getApplicationOpenIdUserInfo
  - postApplicationOpenIdUserInfo
  - getApplicationJsonWebKeySet
  - getApplicationHeadlessConfiguration
  - startApplicationHeadlessTransaction
  - logoutApplicationUserHeadless
  - listApplicationUserHeadlessAccountConnections
  - linkApplicationUserHeadlessAccountConnection
  - unlinkApplicationUserHeadlessAccountConnection
  - launchApplicationUserHeadlessAccountConnection
  - returnApplicationUserHeadlessAccountConnection
  - signInApplicationUserHeadlessPassword
  - signUpApplicationUserHeadlessPassword
  - requestApplicationUserHeadlessPasswordReset
  - resetApplicationUserHeadlessPassword
  - openApplicationUserHeadlessPasswordResetLink
  - resendApplicationUserHeadlessVerificationEmail
  - openApplicationUserHeadlessEmailVerificationLink
  - sendApplicationUserHeadlessEmailOtp
  - verifyApplicationUserHeadlessEmailOtp
  - sendApplicationUserHeadlessPhoneOtp
  - verifyApplicationUserHeadlessPhoneOtp
  - startApplicationUserHeadlessSocial
  - launchApplicationUserHeadlessSocial
  - completeApplicationUserHeadlessSocialError
  - getApplicationSocialCallbackGoogle
  - postApplicationSocialCallbackGoogle
  - getApplicationSocialCallbackFacebook
  - postApplicationSocialCallbackFacebook
implementation:
  - services/iam/src/auth/authMethods.ts
  - services/iam/src/auth/AuthOperations.ts
  - services/iam/src/auth/socialOperations.ts
  - services/iam/src/auth/oauthStorage.ts
  - services/iam/src/auth/providerSession.ts
  - services/iam/src/auth/authProofs.ts
  - services/iam/src/services/OAuthClientSecretCodec.ts
  - services/iam/src/repositories/ApplicationOAuthClientRepository.ts
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthorizationContextService.ts
  - services/iam/src/api/http/application-auth/routeManifest.ts
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthHeadlessController.ts
  - services/iam/src/api/http/application-auth/applicationAuthHttpPlugin.ts
  - services/iam/src/auth/applicationAuthRouteManifest.ts
  - services/iam/src/services/ApplicationOAuthClientAuthenticator.ts
  - services/iam/src/repositories/ApplicationAuthorizationContextRepository.ts
  - services/iam/src/auth/applicationAuthSessionPolicy.ts
  - services/iam/src/api/graphql-admin/schema/application-oauth-client.graphql
  - services/iam/src/services/ApplicationOAuthClientManagementService.ts
  - services/iam/src/repositories/ApplicationAuthAdminMutationRepository.ts
  - packages/broker-contracts/src/actions/iam.ts
  - services/iam/docs/application-auth.openapi.overrides.yaml
tags:
  - application-auth
  - headless
  - oauth
---

## Requirements

### BR-k4rl — Shared atomic request rate counters

In staging and production, all IAM instances use a shared application auth counter store. Checking
and consuming a limit are performed atomically. The window starts with the first allowed request;
rejected requests and non-consuming checks do not extend the window. A non-consuming check does not
create or increment a counter. Keys passed to the store contain hashes of identifiers, without the
original email and IP. Staging and production must provide `UPSTASH_REDIS_REST_URL` and
`UPSTASH_REDIS_REST_TOKEN` to IAM. Missing store settings block startup. Unavailability of a
configured store is handled by the existing policy of the specific limit: required checks reject the
request with a temporary error, and checks with a fail-safe mode keep a stricter local limit. The
sandbox environment (`development`) uses local counters.

#### SC-k4rl — Shared limit for requests through different instances

Two IAM instances simultaneously receive requests for the same key with a limit of one request. Only
one request is allowed; the second is rejected with the remaining window time.

#### SC-k4rp — Missing shared store settings

In staging or production, the counter store address or token is missing. IAM rejects the
configuration at startup instead of starting with broken code delivery.

#### SC-k4rq — A non-consuming check does not block the next attempt

A non-consuming check is performed several times for an empty counter. The requests are allowed, and
no counter is created. After the limit is exhausted, the check returns a rejection without changing
the counter expiry; after the window expires, the request is allowed again.

### BR-k4h1 — The headless API is available only to a trusted server-side client

Each application with configured callback URLs has exactly one confidential web client. Service
bootstrap or the initial callback list in Admin authentication settings provisions it. Service
bootstrap requires an OAuth callback on its trusted origin. Admin and bootstrap accept no browser
logout settings. The client uses `client_secret_basic` and PKCE S256 with consent skipped. A client
provisioned from Admin authentication settings holds every account scope; a service-provisioned
client holds the account scopes its bootstrap lists. A form `client_id` cannot authenticate a client
for token exchange, introspection or revocation. Only the application server may call the headless
API to authenticate users. Browser navigation is limited to signed email links and social flows. A
request with an `Origin` header must be rejected with `403`, and a client authentication error must
return `401 invalid_client` without disclosing the reason. IAM must reject headless preflights and
unknown paths with `404` before resolving notification providers. Headless logout must work
independently of notification delivery.

#### SC-k4w7 — Client authentication on token endpoints

A service provisions its application with one callback and no logout settings. It exchanges a code
with HTTP Basic and PKCE. Sending the resulting token with only a form `client_id` to introspection
or revocation returns `401` and leaves the token active.

#### SC-k4h2 — Rejecting an unauthenticated caller and a browser

A caller without a client secret sends a request to create a headless transaction and receives
`401 invalid_client`. A server-side web client with a valid secret sends the same request with an
`Origin` header and receives `403`. The same client without `Origin` and with end-user data receives
`201` with a transaction ID.

### BR-k4h3 — The request carries end-user data

Every headless API step request, except the social browser redirect, must contain
`zaytra-end-user-ip` with a valid IP address and may contain `zaytra-end-user-agent` of at most 512
characters. Per-end-user rate limits must be calculated from these values, not from the address of
the server-side client.

Since the IP is set by the server-side client itself, IP-independent per-identity limits and an
overall client limit apply on top of the per-IP limits. Password sign-in is limited only by failed
attempts per email (20 per hour), so that an outsider who knows an email cannot lock its owner out
with failed attempts. Password sign-up is limited to 20 attempts per hour per email, and one-time
code requests to 10 requests per hour per email or phone.

#### SC-k4hq — Failed password sign-in attempts exhaust the identity limit

Within an hour, the server-side client calls password sign-in twenty times with an incorrect
password for the same email from different end-user IPs. The next attempt for this email receives
`429 slow_down` until the window ends. Successful sign-in attempts do not consume this limit.

#### SC-k4h4 — Missing end-user IP

The server-side client calls the password sign-in step without the `zaytra-end-user-ip` header and
receives `400 invalid_request`. The transaction does not consume an attempt and does not move to the
next state.

### BR-k4h5 — The transaction binds the steps to the authorization parameters

Creating a transaction must validate the registered `redirect_uri`, the subset of allowed scopes,
`resource`, `code_challenge_method=S256`, the `code_challenge` format and the lengths of `state` and
`nonce`. A transaction lives for a limited time, and every successfully accepted step must replace
its ID with a new one; the previous ID is no longer accepted after that. After five failed attempts
the transaction must be terminated, and the next step must receive `transaction_expired`. Each ID
replacement extends the transaction by 10 minutes, but no longer than 30 minutes from its creation.
A concurrent repeat of a step with the same ID is executed only once. The request must be signed by
the active realm key and bound to the same attempt. An attempt from an earlier key version must
expire without carrying the user's decision to its replacement.

#### SC-f2zx — The client changes sign-in steps

A platform client receives a second-factor challenge and starts another password attempt. The new
transaction cannot complete the previous challenge. A missing, expired or exhausted challenge ends
verification with `transaction_expired`. A malformed authenticator code is rejected before the
transaction rotates.

#### SC-k4h6 — Reusing a stale transaction ID

The client creates a transaction, calls the one-time code sending step and receives a new ID.
Calling the step again with the previous ID returns `transaction_expired`, and a call with the new
ID is accepted.

#### SC-k4hr — Concurrent duplicate step

The server-side client simultaneously sends two password sign-in requests with the same transaction
ID. One request is executed and receives a new ID, the second receives `transaction_expired`; no
second session and no second authorization code are created.

#### SC-k4hs — Absolute transaction lifetime

The server-side client keeps a transaction alive by calling steps more often than every 10 minutes.
30 minutes after the transaction was created, the next step receives `transaction_expired`.

#### SC-k4h7 — Exhausting failed attempts

The client calls password sign-in five times with an incorrect password. The first responses contain
`invalid_grant` and a new transaction ID; after the fifth attempt the transaction is terminated and
any subsequent step receives `transaction_expired`.

### BR-k4h8 — A successful sign-in ends with an authorization code

A hold on the owning organization, maintenance or a pending deletion must prevent sign-in and
completion of an earlier authorization, including exchange and refresh. Reopening access must still
require a valid transaction and grant.

A successful sign-in, sign-up, one-time code verification or social sign-in step must complete the
transaction with a response with status `completed`, a single authorization code, the original
`state` and the application issuer `iss`. The authorization code is exchanged for tokens only
through `/oauth2/token` with the PKCE verifier of the same transaction and authentication of the
same client. The authorization belongs to the issuing application and session. A platform client
cannot start or complete an application transaction. Repeating a completed authorization must not
affect other grants held by the same client and user. Each registered `redirect_uri` is valid for
the server-side transaction independently of the browser origin allowlist. When email verification
is disabled, a password step without `verify_uri` must omit the verification callback. A password
reset request uses its own `reset_uri` and must never substitute an email verification callback.

#### SC-7zrf — The platform client has no application privileges

The platform's Admin client attempts a headless transaction in an application realm. The request
receives `401 invalid_client` and creates no transaction or session.

#### SC-k4h9 — Password sign-in followed by a code exchange

A user with a verified email enters the correct password. The step response contains `completed`,
`code`, the transaction `state` and `iss`. Exchanging the code with the correct verifier at
`/oauth2/token` returns tokens. A repeated exchange of the same code returns `invalid_grant` and
closes the original authorization even when no refresh token was issued. Presenting the issued
access token to the revocation endpoint while it is active returns `unsupported_token_type` and
leaves the authorization usable.

#### SC-k4w8 — Password steps across registered callback origins

An application registers callbacks on two different origins and leaves its trusted browser origins
empty. With email verification disabled the user signs up on the first origin and signs in on the
second. Both steps complete without `verify_uri`. The server exchanges each code with its original
callback and PKCE verifier.

#### SC-k4ht — Sign-in with a one-time code from email

The user requests a code by email and receives `otp_sent` with a new transaction ID. They enter the
received code, the response contains `completed` with an authorization code, and the user's email is
considered verified.

#### SC-k4hu — Sign-in with a one-time code from SMS

The user requests a code to their phone and receives `otp_sent`. They enter the received code, and
the response contains `completed` with an authorization code.

### BR-k4hv — A sign-in method disabled by policy is unavailable

A sign-in or sign-up method step that is disabled by the application policy must respond with
`404 not_found`, even if the route exists for another method (for example, password sign-in when
only password sign-up is allowed). Sign-up with a method for which only sign-in is allowed responds
with `signup_disabled`.

#### SC-k4hw — Password sign-in disabled, password sign-up enabled

The application allows password sign-up, and password sign-in is disabled. The server-side client
calls password sign-in with correct credentials and receives `404 not_found`; no authorization code
is issued.

### BR-k4hx — An authentication provider failure is not treated as invalid credentials

If an internal authentication call fails with a server error, the step must respond with
`503 temporarily_unavailable`, and with `429 slow_down` when the provider applies its own rate
limit. Such responses carry a new transaction ID and do not increment the failed attempt counter. A
rate limit must preserve the provider's retry interval in both `Retry-After` and `retry_after`.

#### SC-k4hy — Failure during password sign-in

During password sign-in, the authentication provider responds with a server error. The server-side
client receives `503 temporarily_unavailable` with a new transaction ID, and the failed attempt
counter does not change. If the provider instead asks the user to wait nine seconds, the client
receives 429, the rotated transaction ID and the same nine-second wait.

### BR-k4ha — Sign-in errors do not disclose whether an account exists

An incorrect password, an unknown email, an incorrect one-time code and a blocked user must produce
the same `invalid_grant`. Sending a one-time code must respond identically for an existing and a new
recipient, no faster than a fixed minimum time, and report `resend_after` and `expires_in`. The
exception in v1 is password sign-up for a taken email, which returns `409 user_exists`. Disabled
sign-up returns `signup_disabled`.

#### SC-k4hb — Unknown email and incorrect password are indistinguishable

The client performs password sign-in for a non-existent email, then for an existing user with an
incorrect password. Both responses have the same status and the code `invalid_grant`.

#### SC-k4hc — Sign-up with a taken email

The client calls password sign-up for the email of an existing application user and receives
`409 user_exists`; the attempt counts toward the transaction's failed attempt counter.

### BR-k4hd — Required email verification does not issue a code

If the application requires email verification, password sign-in and sign-up of a user without a
verified email must return `verification_required` without an authorization code.

#### SC-k4he — Sign-up with required email verification

A new user signs up with a password in an application with required email verification. The response
contains `verification_required` and no code; after the email is verified, password sign-in ends
with a code.

#### SC-k4hz — Sign-up without automatic sign-in

The application allows password sign-up but has password sign-in disabled. A new user signs up, and
the response contains `sign_in_required` with a new transaction ID and no code.

### BR-k4u1 — An email code removes access added before the address was proven

Anyone can sign up with an address that they do not own. When a one-time email code signs in an
existing user whose email is not verified, IAM must delete the password and all linked accounts of
this user, end all earlier sessions and mark the email as verified before it issues the new session.
The user ID and the profile must stay the same. A code for a user with a verified email must not
remove any sign-in method or session.

#### SC-k4u2 — The owner of the address takes over an unverified sign-up

A person signs up with a password and the email address of someone else, and does not verify it. The
owner of the address signs in with an email code and receives the same user. Password sign-in with
the earlier password then returns `invalid_grant`.

### BR-k4hf — Social sign-in goes through a one-time browser redirect

The social start step must return a one-time redirect URL with a short lifetime. Following this URL
consumes the ticket and the transaction and redirects the browser to the provider; a repeated
redirect is rejected. A provider error or a user refusal must return the browser to the
transaction's `redirect_uri` with `error`, the original `state` and `iss`, where `error` takes the
values `access_denied`, `account_not_linked` or `server_error`.

The social start step completes the server-side client's transaction: the response does not contain
a new ID, and if the user did not open the link or came back, a new transaction is needed. If the
provider returned the browser with a state that cannot be read (the state cookie is missing or has
expired), IAM returns a JSON error without redirecting, because the transaction cannot be determined
from such a response. IAM must record one `provider_callback` event for the original provider result
before handling any fallback. Social sign-in link redirects are rate limited by browser IP.

#### SC-k4w9 — Invalid state during social sign-in

A callback arrives without `state`, with an unknown state or without the matching state cookie. IAM
records `failure` with reason `callback_state_invalid` once and responds with `400` JSON without a
`Location` header. A user refusal with valid state still returns `access_denied` to the client
application.

#### SC-k4hg — Reusing a social sign-in link

The client receives a social redirect URL, the browser opens it and goes to the provider. Opening
the same URL again does not redirect to the provider but returns an error.

#### SC-k4i1 — Email already taken by another sign-in method

A user signs in through a social provider with an email that is already registered with a password
and not linked to that provider. The browser returns to the transaction's `redirect_uri` with
`error=account_not_linked`, the original `state` and `iss`; no session is created.

#### SC-k4i2 — Planted social sign-in link

An attacker obtains a social sign-in link for their own transaction and sends it to a victim. After
signing in at the provider, the victim's browser returns to `redirect_uri` with the `state` of
someone else's transaction, and the server-side client rejects the response because the `state` does
not match the browser's transaction.

#### SC-k4hh — User refusal at the provider

The user denies access at the social provider. The browser returns to the transaction's
`redirect_uri` with `error=access_denied`, the original `state` and `iss`.

### BR-k4hi — Direct Better Auth JSON routes are closed to browsers and clients

The direct Better Auth sign-in and sign-up routes (`/sign-in/email`, `/sign-up/email`,
`/sign-in/email-otp`, `/email-otp/send-verification-otp`, `/phone-number/send-otp`,
`/phone-number/verify`, `/sign-in/social`, `/request-password-reset`, `POST /reset-password`,
`/send-verification-email`) must not be available through the public application auth boundary. All
sign-in flows start through the headless API. IAM must return 404 without HTML or a redirect for
interactive sign-in, consent, session, authorization and discovery endpoints.

#### SC-k4hj — Only headless transactions can start sign-in

A client probes `/login`, `/signup`, `/consent`, `/oauth2/authorize`, `/sign-in/email`,
`/oauth2/end-session`, the session routes and both discovery documents. Each responds with 404,
without a session cookie or a redirect. Setting initial callback URLs creates one confidential
client. A second provisioning attempt fails and preserves the original client. Its server starts a
transaction and exchanges the resulting code with PKCE.

### BR-k4hk — Secret rotation keeps the previous secret for 24 hours

Rotating the secret of a client application's web client must keep the previous secret valid for
client authentication on the headless API and OAuth endpoints for 24 hours, after which the previous
secret is rejected. Rotation with `revokePrevious` must stop accepting the previous secret
immediately. Rotating the secret of an administrator-managed OAuth client provides no overlap
window.

#### SC-k4hl — Authentication with the previous secret after rotation

The owning service rotates the service-linked web client secret. Within 24 hours the client
successfully authenticates with both the previous and the new secret. At the exact end of the window
the previous secret receives `401 invalid_client`. Token exchange, introspection, revocation and
headless requests apply the same deadline. A stale client revision cannot extend the window or
transfer acceptance to a different realm.

#### SC-k4i3 — Immediate revocation of the previous secret

A project administrator suspects a secret leak and rotates it with `revokePrevious`. Immediately
after the rotation, a request with the previous secret receives `401 invalid_client`, and the new
secret is accepted.

### BR-k4i4 — The code exchange limit is counted per end user

At `/oauth2/token`, a client application's web client may pass `zaytra-end-user-ip` after successful
authentication; then the code exchange and refresh limit is counted per end-user IP, and an overall
client limit applies on top of it. Without this header only the overall client limit applies. Other
confidential clients do not use the header and are limited by the request IP.

#### SC-k4i5 — Code exchange through the client application server

The client application server exchanges codes of two application users from its own IP, passing
their IPs. Each exchange counts toward the limit of its own application user, not toward the overall
IP limit of the client application server. A rejection includes the retry interval, regardless of
which layer enforced the limit.

### BR-k4i6 — Sign-in settings for a custom UI

`GET configuration` must return the enabled sign-in and sign-up methods, password reset
availability, password and code requirements, the email verification mode, the default language and
the configuration revision, as well as an `ETag` bound to the realm, revision and effective
settings. A request with a matching `If-None-Match` receives `304` without a body.

#### SC-k4i7 — Repeated settings request without changes

The server-side client receives the settings and the `ETag`, then repeats the request with this
`ETag` in `If-None-Match` and receives `304`. If email delivery then becomes unavailable, a new
response omits dependent methods. A verified user can still sign in with a password. Mandatory
verification continues to prevent an unverified user from receiving an authorization code.

### BR-k4i8 — A headless sign-in session is not extended

A user session created by headless sign-in is not extended by activity: it lives exactly the
configured application session lifetime from sign-in. After it expires, refresh token exchange is
rejected and the user signs in again.

#### SC-k4i9 — Headless sign-in session expiry

A user signed in through the headless API, and the server-side client regularly refreshes tokens.
After the application session lifetime expires, the refresh is rejected and the server-side client
starts a new sign-in. A live platform login for the same address cannot extend or replace the
expired application session.

### BR-k4hm — Sign-out revokes the client session idempotently

Pending deletion, maintenance and holds must preserve the application's sign-out and token
revocation routes without permitting new authentication.

The sign-out step must accept a refresh token or `id_token_hint` issued to the same client, revoke
the associated application user session and all its grants, and respond with `200` and status
`logged_out` even for a rotated predecessor, an already revoked session or an unknown session. A
required dependency failure must return 503. Tokens of another client must not revoke the session.

#### SC-k4hn — Repeated sign-out

The client calls sign-out with the user's refresh token, the session is revoked and the refresh
token can no longer be exchanged. A repeated call with the same token again returns
`200 logged_out`.

#### SC-kg14 — Sign-out while the application is on hold

An application goes on hold after issuing two sessions. A second replica rejects normal access and
refresh, but still accepts revocation of the first grant and sign-out of the second. Both grants
close and another application remains usable.

### BR-k4ho — Headless sign-in attempts are audited

Audit events for transaction start, sign-in, sign-up, one-time code request and sign-out must
contain the headless channel, the sign-in method and the result category, including `rate_limited`
and `transaction_expired`, but not the plaintext user ID, email, phone, password or code.

#### SC-k4hp — Auditing a failed sign-in

A failed password sign-in produces a headless sign_in event with method password, result failure and
category invalid_credentials. The event excludes the email and password.

#### SC-s7hl — A client limit precedes password verification

An authenticated client reaches its request ceiling before password verification. The attempt
records a rate limit and the absence of provider entry. The credential and the transaction reference
remain private.

### BR-k4j1 — Password reset is requested as a transaction step

The password reset request step must be available only when the application policy allows reset, and
must accept an email and the address of the client application's new password page. The page address
must have the same origin as the transaction's `redirect_uri`, otherwise the step responds with
`invalid_request`. The link in the email must lead to an application auth redirect that sends the
browser to the client application page with the reset token, or with `error=invalid_token` if the
token is invalid or expired. The signed redirect must stay valid longer than the reset token, so
that an expired token leads to the client application page, and must be accepted after key rotation
as long as its key version is available and the original client still accepts the redirect origin.
IAM must recheck the active client and ticket when the browser opens the signed link. A valid
destination with a missing, replaced, cancelled or spent token receives `error=invalid_token`. An
invalid signed destination produces a JSON error without a redirect. The step responds with
`reset_link_sent` with a new transaction ID identically for an existing and an unknown email, no
faster than a fixed minimum time; an email delivery failure does not change the response and is
recorded in the audit log. The step is limited by the password reset request limits per pair of
email and end-user IP, per IP and per single email.

#### SC-k4j2 — Password reset via a link to the client application page

An application user requests a password reset for their email with the client application page
`https://app.example/account/reset-password`. They open the link from the email, the browser goes
through the application auth redirect and lands on the client application page with the `token`
parameter.

#### SC-k4j3 — Reset page with a foreign origin

The server-side client requests a password reset with a page on an origin that is not in the
transaction's `redirect_uri`. The step responds with `invalid_request` with a new transaction ID,
and no email is sent.

#### SC-k4j4 — Reset for an unknown email

The server-side client requests a password reset for an email that has no account. The response
matches the response for an existing user, and no email is sent.

#### SC-k4jo — Reset email delivery failure

The email queue is unavailable. The server-side client requests a password reset for an existing and
for an unknown email and receives `reset_link_sent` in both cases; for the existing email the audit
log records `delivery_unavailable`.

#### SC-k4jp — Opening the reset link after the token expires

An application user opens the link from the reset email two hours later. The browser lands on the
client application page with `error=invalid_token`, not on the application auth error page.

### BR-k4j5 — The new password is set using the reset token

Setting a new password must be performed by a server-side client request with the token from the
link and the new password, outside a sign-in transaction. The password must meet the same
requirements as at sign-up. A successful reset responds with `password_reset`, ends all sessions of
the application user and does not sign in: the application user signs in again. An invalid, expired
or used token responds with `invalid_grant`.

#### SC-k4j6 — Setting a new password

An application user enters a new password on the client application page, the server-side client
sends it with the token from the link and receives `password_reset`. The application user's previous
sessions can no longer be refreshed, and sign-in with the new password ends with an authorization
code.

#### SC-k4j7 — Reusing a reset token

The server-side client resends an already used reset token and receives `invalid_grant`; the
password does not change.

### BR-k4j8 — The email verification message is resent

If the application requires email verification, the step for resending the verification email must
accept an email and respond with `verification_sent` with a new transaction ID identically for an
unknown, an unverified and an already verified email, no faster than a fixed minimum time; an email
delivery failure does not change the response and is recorded in the audit log. The step is limited
by its own limits per pair of email and IP, per IP and per single email, and does not consume the
password reset limits. The email link leads to the same verification page as the sign-up email and
is sent with any `emailVerificationMethod`, just like the sign-up email. Without required email
verification, the step responds with `404 not_found`.

#### SC-k4j9 — Resending the verification email

An application user signed up, received `verification_required` with the `link` method and could not
find the email. The server-side client calls resend for their email, receives `verification_sent`,
and the application user receives a new email with a verification link.

### BR-k4jl — Email verification by link returns to the client application page

When email verification is enabled, password sign-in, password sign-up, verification email resend
and `social/start` for a provider that allows sign-up require a client page address `verify_uri` on
the same origin as the transaction's `redirect_uri`. Resend always requires both `email` and
`verify_uri`. A missing or foreign page results in `invalid_request` with a new transaction ID. IAM
sends no email and issues no social launch URL. The verification email must lead through a signed
application auth redirect with the verification token to the client application page. The redirect
itself verifies the token and adds `email_verified=true` only if this redirect verified the email;
an invalid, expired, missing or used token, including a token for an already verified email, yields
`error=invalid_token`. The signed redirect must stay valid longer than the verification token and be
accepted after key rotation while its key version is available. Before consuming the proof, IAM must
recheck the signed client and its registered redirect origins. An empty `ref` is invalid. The
redirect signature is not accepted by the password reset redirect, and vice versa.

#### SC-k4jm — Email verification on the client application page

An application user signs up with a password with the verification page
`https://app.example/account/verify-email` and receives `verification_required`. They open the link
from the email, the email becomes verified, and the browser lands on the client application page
with `email_verified=true`. Opening the same link again leads to the same page with
`error=invalid_token`.

#### SC-k4jq — Verification redirect without a token

An attacker takes the signed redirect from the email address and opens it without a token. The
browser lands on the client application page with `error=invalid_token`, and the email is not
verified.

#### SC-k4jn — Missing or foreign verification page

With verification required, the server omits the verification page or supplies a different origin.
Each attempt returns invalid_request and a fresh transaction identifier. IAM sends no email.

### BR-k4ja — Linked accounts are available with the application user's access token

Requests to linked social accounts must carry an application user access token issued to the same
client for the application resource, and the session of this token must be valid; otherwise the
request receives `401 invalid_token`. Reading connections must require `account.connections.read`
and linking or unlinking must require `account.connections.write`. A missing scope must produce
`403 insufficient_scope` even when the client can skip consent. The list of links must contain the
enabled providers and the providers already linked to the user, with an enabled flag and the state
`connected`, `not_connected` or `conflict`, as well as the `reauthentication_required` flag for a
session older than 10 minutes.

#### SC-k4jb — List of an application user's links

An application user signed in with a password, and Google is enabled in the application. The
server-side client requests the links with a token granting `account.connections.read` and receives
Google in the state `not_connected` and `reauthentication_required=false`.

#### SC-k4jc — Access token of another client

The server-side client requests the links with an access token issued to another application's
client and receives `401 invalid_token`.

### BR-k4jd — Changing links requires a recent sign-in

Linking and unlinking a provider must require a session no older than 10 minutes. A request with an
older session receives `403 reauthentication_required` and does not change the links. When a recent
session reaches the linking rate limit, IAM must return HTTP 429 and record the authenticated actor
and the selected provider in the audit event.

#### SC-k4je — Changing links after an old sign-in

An application user signed in more than 10 minutes ago and tries to unlink Google. The request
receives `403 reauthentication_required`; after a new sign-in the unlinking succeeds.

### BR-k4jf — Linking a provider goes through a one-time browser redirect

Linking must accept an enabled provider and a client application return address with the origin of
one of the client's registered `redirect_uri` values, and respond with a one-time redirect URL valid
for 60 seconds. Linking for an application user without a verified email is rejected with
`403 verification_required` without issuing a redirect: any browser can open the redirect URL, and
without this condition an outsider who registered someone else's email could link the provider
account of that email's owner to their own account. The redirect consumes the link, checks that the
application user session is valid and recent, and redirects the browser to the provider; a repeated
redirect is rejected. The redirect is also rejected without redirecting to the client application if
the client is disabled or the return address no longer belongs to the origin of its `redirect_uri`.
IAM must repeat this check at the provider return before redirecting with either success or failure.
Application auth session cookies must not reach the browser. After the provider, the browser returns
to the client application address with `connection=linked` or with `connection_error`, which takes
the values `access_denied`, `email_mismatch`, `account_conflict`, `reauthentication_required` or
`linking_failed`. `connection=linked` is added only if the provider link was saved for the user. If
the provider state could not be read, the browser returns to the client application address with
`connection_error=linking_failed` instead of staying on the application auth error page.

#### SC-k4jg — Linking Google

An application user with a recent session links Google from the client application's account page.
The browser opens the redirect URL, signs in at Google and returns to the account page with
`connection=linked`; in the list of links Google gets the state `connected`.

#### SC-k4js — Linking without a verified email

An attacker signs up with a password using someone else's email in an application without required
email verification and immediately requests linking Google. The request receives
`403 verification_required`, no redirect URL is issued, and the links do not change.

#### SC-k4jh — Reusing a linking link

An attacker obtains an already opened linking redirect URL and opens it. The redirect is rejected,
and the attacker's provider account is not linked.

#### SC-k4jr — Expired provider state during linking

An application user starts linking Google and returns from the provider 12 minutes later. The
provider state has already expired, and the browser returns to the client application's account page
with `connection_error=linking_failed`.

#### SC-k4ji — Provider account linked to another user

An application user links a Google account that is already linked to another application user. The
browser returns to the client application page with `connection_error=account_conflict`, and the
links do not change.

### BR-k4jj — Unlinking preserves a sign-in method

Unlinking must remove the single provider link and respond with `unlinked`. If the provider is not
linked, the request receives `invalid_request`; if there are several links for the provider, it
receives `409 account_conflict`. Unlinking the user's last sign-in method is rejected with
`last_login_method`.

#### SC-k4jk — Unlinking the last sign-in method

An application user signed up through Google and never set a password. They try to unlink Google and
receive `last_login_method`; the link is preserved.
