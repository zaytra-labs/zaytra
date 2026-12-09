---
id: "k4hd"
type: contract
title: Headless application user authentication for a server-side web client
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/contract-application-phone-otp-auth]]"
related_adrs:
  - "[[specs/docs/adrs/iam-headless-application-auth]]"
implementation:
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthHeadlessController.ts
  - services/iam/src/api/http/application-auth/applicationAuthHttpPlugin.ts
  - services/iam/src/auth/applicationAuthRouteManifest.ts
  - services/iam/src/services/ApplicationOAuthClientAuthenticator.ts
  - services/iam/src/repositories/ApplicationAuthorizationContextRepository.ts
  - services/iam/src/auth/applicationAuthSessionPolicy.ts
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
original email and IP. Missing store settings block service startup in staging and production.
Unavailability of a configured store is handled by the existing policy of the specific limit:
required checks reject the request with a temporary error, and checks with a fail-safe mode keep a
stricter local limit. The sandbox environment (`development`) uses local counters.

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

The application auth `/headless/v1/*` routes must accept only requests from a confidential OAuth
client with `client_secret_basic`, the `headlessEnabled` flag enabled and consent skipped. The
`headlessEnabled` flag is set only for a service-managed web client and cannot be changed through
the Admin API. A request with an `Origin` header must be rejected with `403`, and a client
authentication error must return `401 invalid_client` without disclosing the reason.

#### SC-k4h2 — Rejecting a public client and a browser

A public application client sends a request to create a headless transaction and receives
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
A concurrent repeat of a step with the same ID is executed only once.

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

A successful sign-in, sign-up, one-time code verification or social sign-in step must complete the
transaction with a response with status `completed`, a single authorization code, the original
`state` and the application issuer `iss`. The authorization code is exchanged for tokens only
through `/oauth2/token` with the PKCE verifier of the same transaction and authentication of the
same client.

#### SC-k4h9 — Password sign-in followed by a code exchange

A user with a verified email enters the correct password. The step response contains `completed`,
`code`, the transaction `state` and `iss`. Exchanging the code with the correct verifier at
`/oauth2/token` returns tokens, and a repeated exchange of the same code is rejected.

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
limit. Such responses carry a new transaction ID and do not increment the failed attempt counter.

#### SC-k4hy — Failure during password sign-in

During password sign-in, the authentication provider responds with a server error. The server-side
client receives `503 temporarily_unavailable` with a new transaction ID, and the failed attempt
counter does not change.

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

### BR-k4hf — Social sign-in goes through a one-time browser redirect

The social start step must return a one-time redirect URL with a short lifetime. Following this URL
consumes the ticket and the transaction and redirects the browser to the provider; a repeated
redirect is rejected. A provider error or a user refusal must return the browser to the
transaction's `redirect_uri` with `error`, the original `state` and `iss`, where `error` takes the
values `access_denied`, `account_not_linked` or `server_error`.

The social start step completes the server-side client's transaction: the response does not contain
a new ID, and if the user did not open the link or came back, a new transaction is needed. If the
provider returned the browser with a state that cannot be read (the state cookie is missing or has
expired), the error is shown on the application's hosted error page, because the transaction cannot
be determined from such a response. Social sign-in link redirects are rate limited by browser IP.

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
`/send-verification-email`) must not be available through the public application auth boundary.
Sign-in flows are performed only through the hosted UI or the headless API.

#### SC-k4hj — Direct email sign-in is closed

The client sends `POST /sign-in/email` to the application auth host with valid credentials and
receives `404`; no session is created.

### BR-k4hk — Secret rotation keeps the previous secret for 24 hours

Rotating the secret of a client application's web client must keep the previous secret valid for
client authentication on the headless API and OAuth endpoints for 24 hours, after which the previous
secret is rejected. Rotation with `revokePrevious` must stop accepting the previous secret
immediately. Rotating the secret of an administrator-managed OAuth client provides no overlap
window.

#### SC-k4hl — Authentication with the previous secret after rotation

An administrator rotates the web client secret. Within 24 hours the client successfully
authenticates with both the previous and the new secret, and after the window expires the previous
secret receives `401 invalid_client`.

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
IP limit of the client application server.

### BR-k4i6 — Sign-in settings for a custom UI

`GET configuration` must return the enabled sign-in and sign-up methods, password reset
availability, password and code requirements, the email verification mode, the default language and
the configuration revision, as well as an `ETag` based on the revision. A request with a matching
`If-None-Match` receives `304` without a body.

#### SC-k4i7 — Repeated settings request without changes

The server-side client receives the settings and the `ETag`, then repeats the request with this
`ETag` in `If-None-Match` and receives `304`.

### BR-k4i8 — A headless sign-in session is not extended

A user session created by headless sign-in is not extended by activity: it lives exactly the
configured application session lifetime from sign-in. After it expires, refresh token exchange is
rejected and the user signs in again.

#### SC-k4i9 — Headless sign-in session expiry

A user signed in through the headless API, and the server-side client regularly refreshes tokens.
After the application session lifetime expires, the refresh is rejected and the server-side client
starts a new sign-in.

### BR-k4hm — Sign-out revokes the client session idempotently

The sign-out step must accept a refresh token or `id_token_hint` issued to the same client, revoke
the associated application user session and always respond with `200` with status `logged_out`,
including for an already revoked or unknown session. Tokens of another client must not revoke the
session.

#### SC-k4hn — Repeated sign-out

The client calls sign-out with the user's refresh token, the session is revoked and the refresh
token can no longer be exchanged. A repeated call with the same token again returns
`200 logged_out`.

### BR-k4ho — Headless and hosted sign-in auditing is symmetric

Audit events for transaction start, sign-in, sign-up, one-time code request and sign-out must
contain the `headless` or `hosted` channel, the sign-in method and the result category, including
`rate_limited` and `transaction_expired` in both channels, but not the plaintext user ID, email,
phone, password or code.

#### SC-k4hp — Auditing a failed sign-in

A user enters an incorrect password through the headless API, then through the hosted UI. Both audit
events have the action `sign_in`, the method `password`, the result `failure` with the category
`invalid_credentials`, and differ only in the channel.

### BR-k4j1 — Password reset is requested as a transaction step

The password reset request step must be available only when the application policy allows reset, and
must accept an email and the address of the client application's new password page. The page address
must have the same origin as the transaction's `redirect_uri`, otherwise the step responds with
`invalid_request`. The link in the email must lead to an application auth redirect that sends the
browser to the client application page with the reset token, or with `error=invalid_token` if the
token is invalid or expired. The signed redirect must stay valid longer than the reset token, so
that an expired token leads to the client application page, and must be accepted after key rotation
as long as its key version is available. The step responds with `reset_link_sent` with a new
transaction ID identically for an existing and an unknown email, no faster than a fixed minimum
time; an email delivery failure does not change the response and is recorded in the audit log. The
step is limited by the password reset request limits per pair of email and end-user IP, per IP and
per single email.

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

The password sign-in, password sign-up and verification email resend steps must accept an optional
client application page address `verify_uri` with the same origin as the transaction's
`redirect_uri`; otherwise the step responds with `invalid_request` with a new transaction ID and no
email is sent. The link in an email sent by such a step must lead through a signed application auth
redirect with the verification token to the client application page. The redirect itself verifies
the token and adds `email_verified=true` only if this redirect verified the email; an invalid,
expired, missing or used token, including a token for an already verified email, yields
`error=invalid_token`. The signed redirect must stay valid longer than the verification token and be
accepted after key rotation as long as its key version is available. Without `verify_uri`, the link
leads to the application's hosted verification page. The redirect signature is not accepted by the
password reset redirect, and vice versa.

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

#### SC-k4jn — Verification page with a foreign origin

The server-side client resends the verification email with a page on an origin that is not in the
transaction's `redirect_uri`. The step responds with `invalid_request` with a new transaction ID,
and no email is sent.

### BR-k4ja — Linked accounts are available with the application user's access token

Requests to linked social accounts must carry an application user access token issued to the same
client for the application resource, and the session of this token must be valid; otherwise the
request receives `401 invalid_token`. The list of links must contain the enabled providers and the
providers already linked to the user, with an enabled flag and the state `connected`,
`not_connected` or `conflict`, as well as the `reauthentication_required` flag for a session older
than 10 minutes.

#### SC-k4jb — List of an application user's links

An application user signed in with a password, and Google is enabled in the application. The
server-side client requests the links with their access token and receives Google in the state
`not_connected` and `reauthentication_required=false`.

#### SC-k4jc — Access token of another client

The server-side client requests the links with an access token issued to another client of the
application and receives `401 invalid_token`.

### BR-k4jd — Changing links requires a recent sign-in

Linking and unlinking a provider must require a session no older than 10 minutes, as on the hosted
links page. A request with an older session receives `403 reauthentication_required` and does not
change the links.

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
