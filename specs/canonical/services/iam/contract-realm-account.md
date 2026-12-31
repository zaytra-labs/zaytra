---
id: "8q3s"
type: contract
title: Public realm endpoints and account self-service
api:
  - applicationHeadlessAccountSessions
  - applicationHeadlessAccountSessionsRevoke
  - applicationHeadlessAccountSessionsRevokeOthers
  - applicationHeadlessAccountSessionsRevokeAll
  - applicationHeadlessAccountPasswordChange
  - applicationHeadlessAccountEmailChange
  - applicationHeadlessAccountEmailConfirm
  - applicationHeadlessAccountEmailCancel
  - platformexchangeOAuthToken
  - platformintrospectOAuthToken
  - platformrevokeOAuthToken
  - platformgetOpenIdUserInfo
  - platformpostOpenIdUserInfo
  - platformgetJsonWebKeySet
  - platformHeadlessAccountTwoFactorEnable
  - platformHeadlessAccountTwoFactorConfirm
  - platformHeadlessAccountTwoFactorDisable
  - platformgetIssuerRelativeOAuthMetadata
  - platformgetOpenIdConfiguration
  - platformHeadlessAccountSessionsRevoke
  - platformHeadlessAccountSessionsRevokeOthers
  - platformHeadlessAccountSessionsRevokeAll
  - platformHeadlessAccountPasswordChange
  - platformHeadlessAccountEmailChange
  - platformHeadlessAccountEmailConfirm
  - platformHeadlessAccountEmailCancel
  - platformgetOAuthAuthorizationServerMetadata
  - opsexchangeOAuthToken
  - opsintrospectOAuthToken
  - opsrevokeOAuthToken
  - opsgetOpenIdUserInfo
  - opspostOpenIdUserInfo
  - opsgetJsonWebKeySet
  - opsHeadlessAccountSessions
  - opsHeadlessAccountTwoFactorEnable
  - opsHeadlessAccountTwoFactorConfirm
  - opsHeadlessAccountTwoFactorDisable
  - opsgetIssuerRelativeOAuthMetadata
  - opsgetOpenIdConfiguration
  - opsHeadlessAccountSessionsRevoke
  - opsHeadlessAccountSessionsRevokeOthers
  - opsHeadlessAccountSessionsRevokeAll
  - opsHeadlessAccountPasswordChange
  - opsHeadlessAccountEmailChange
  - opsHeadlessAccountEmailConfirm
  - opsHeadlessAccountEmailCancel
  - opsgetOAuthAuthorizationServerMetadata
  - platformHeadlessAccountSessions
  - platformHeadlessAccountPasswordSet
  - opsHeadlessAccountPasswordSet
  - applicationHeadlessAccountPasswordSet
  - applicationHeadlessAccountProfileUpdate
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-application-headless-auth]]"
  - "[[specs/canonical/services/iam/contract-platform-credentials]]"
related_adrs:
  - "[[specs/docs/adrs/iam-authentication-storage]]"
  - "[[specs/docs/adrs/iam-headless-application-auth]]"
implementation:
  - packages/observability/src/diagnostics.ts
  - packages/observability/src/sentry-policy.ts
  - services/iam/src/api/http/iamHttpConfiguration.ts
  - services/iam/src/api/http/application-auth/applicationAuthHttpPlugin.ts
  - services/iam/src/api/http/application-auth/account.ts
  - services/iam/src/api/http/application-auth/ApplicationOAuthResourcePolicyGuard.ts
  - services/iam/src/api/http/application-auth/rawRequestBridge.ts
  - services/iam/docs/application-auth.openapi.overrides.yaml
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthHeadlessController.ts
  - services/iam/src/api/openapi.ts
  - services/iam/src/auth/accountCommands.ts
  - services/iam/src/auth/applicationAuthRouteManifest.ts
  - services/iam/src/auth/applicationOAuthPolicy.ts
  - services/iam/src/auth/platformBootstrap.ts
  - services/iam/src/auth/tokenKey.ts
  - services/iam/src/auth/verifyRealmJwt.ts
  - services/iam/src/repositories/AuthAccountRepository.ts
  - services/iam/src/repositories/ApplicationTokenValidationRepository.ts
  - services/iam/src/services/ApplicationTokenValidationService.ts
  - services/iam/src/repositories/ApplicationAuthAdminMutationRepository.ts
  - services/iam/src/repositories/ApplicationOAuthClientRepository.ts
  - services/iam/src/services/ApplicationAuthAuditService.ts
---

## Requirements

### BR-8qs1 — Both issuers expose only their public routes

IAM must expose only headless authentication, signed links, social callbacks, token operations,
userinfo and JWKS for both the platform and application issuers. Only the platform publishes
discovery. Its metadata must include `zaytra_headless_transaction_endpoint` at
`/headless/v1/transactions` relative to the selected platform issuer and omit
`authorization_endpoint` and `end_session_endpoint`. Platform OpenID discovery must follow the
issuer path. OAuth authorization server metadata must precede the issuer path with
`/.well-known/oauth-authorization-server`. Redirects, cookies, recovery links and provider callbacks
must belong to the selected realm. The public contract must exclude raw session routes, private
context endpoints and authentication library responses containing session tokens. The provider must
receive the same canonical path as the route policy and the original query. Discovery and OpenAPI
must identify refresh tokens as the only explicitly revocable credential. Platform discovery and
OpenAPI must advertise only Admin scopes and Basic client authentication. Only application realms
expose social account connections.

Cross-origin browser access is limited to discovery, JWKS, token and userinfo endpoints for allowed
origins. These endpoints must ignore session cookies and omit the credentials permission. Headless
routes, including account operations, must not allow CORS. Unknown routes and unsupported preflights
must return 404 before notification provider lookup. Discovery, JWKS, token exchange, userinfo,
introspection, revocation and logout must remain independent of notification delivery. OpenAPI must
describe 429 with `Retry-After` and temporary 503 responses for both platform email verification
operations.

#### SC-8qs1 — Both discovery documents identify the same transaction endpoint

A client reads both Platform documents on a deployment with a public origin. Each endpoint uses that
origin and the Platform issuer path. Application discovery returns 404 for both existing and missing
applications. The token response contract distinguishes the access lifetime from
`refresh_token_expires_in`, which may reach zero when less than a full second of the refresh
lifetime remains.

#### SC-8qs2 — A logged-in browser requests the library session routes

In both realms, even with a valid cookie, GET requests to `/get-session` and `/list-sessions` and
POST requests to `/revoke-session` and `/sign-out` return 404. A session cookie alone cannot
authorize an account change.

#### SC-8qsc — A registered origin requests an IAM sign-in page

A signed-in browser includes an IAM session cookie. Requests for `/login`, `/signup`, `/consent`,
`/account`, `/oauth2/authorize` and `/oauth2/end-session` and their preflights return 404 without
CORS permission. A JWKS request from the same registered origin succeeds without credentialed CORS.

### BR-8qs2 — Authority is checked for each account operation

A headless operation must require a trusted server client, its own user's active access token in
`zaytra-end-user-access-token`, and the required permission in both the issued scope and current
client, resource, grant and applicable consent. The subject and session must come exclusively from
these credentials. A missing permission must return 403 `insufficient_scope`. A service-linked web
client must receive only the account permissions its trusted provisioning lists. The
administrator-managed web client of an application must receive every account permission, because it
is the application's own server; a transaction must still request each permission it uses. The
system Admin client must have only session and credential permissions in addition to its login
scopes. If a live realm changes its policy revision during an account operation, IAM must return 503
`temporarily_unavailable` without changing the account.

#### SC-8qs3 — Policy is narrowed after token issuance

A client requests and receives `account.sessions.read`. The list succeeds until this permission is
removed from the client, resource or consent. IAM closes that grant. A subsequent list request
returns 401, introspection reports an inactive token and refresh fails even if the permission
returns. A different live grant issued without the required scope receives 403. A simultaneous
locale change during a valid account request returns 503 and the user can retry with the same
session.

#### SC-8qs4 — Authentication alone grants no permission

A client with skipped consent holds a token with `openid profile`. It receives 403 on a session list
request.

#### SC-8qp1 — An administrator configures the callback of an application

An administrator sets the first callback URL of an application. Its new web client starts a
transaction that requests `account.sessions.read` and `account.profile.write`, and the resulting
token lists sessions. A service that provisions its application without account permissions gets a
client whose transaction requesting `account.sessions.read` is rejected with `invalid_scope`.

### BR-8qs3 — Session listing and revocation respect the current session

IAM must list active sessions of the current identity in one realm in a single snapshot, ordered by
descending creation date and then ascending ID. Entries must expose only public IDs, dates, IP, user
agent and current-session status. Headless reads must require `account.sessions.read`. Revocation
must require `account.sessions.revoke` and an authentication no more than ten minutes old. A refresh
must not extend that window. An old session must receive `reauthentication_required` and the user
must explicitly repeat the decision after signing in. Local logout must remain available without
recent authentication or account scopes.

A revocation that succeeds while its journal record cannot be written must raise a signal for
reconciliation. Commands for the devices of an Ops account must apply only while the operator
assignment is in force.

#### SC-a5d1 — Anonymous session list

A request from the system client without a user grant receives 401 and no list of devices. The Admin
GraphQL schema exposes profile reads and updates. Only the account API may manage devices.

#### SC-8qs5 — Revoking other devices

Two sessions are active and a third has expired. Only the two live sessions appear. A foreign
session and an unknown ID produce the same result. Targeted revocation cannot close the current
device. Revoking others closes one session and its grants, reports one and preserves this device.
Revoking all then ends this device too. An operator listing devices after a role replacement sees
only devices for the new role. A device from the previous role cannot submit an account change.

#### SC-8qs6 — Renewing a token does not renew authentication

Eleven minutes after sign-in a valid refreshed token can list sessions. Revocation returns 403, and
signing in again does not execute the declined command. Admin returns `REAUTHENTICATION_REQUIRED`
for a stale session and `FORBIDDEN` for missing permission. A refused operation has no effect and
cannot report a successful logout. A permitted request to close other sessions succeeds with a count
of zero when the current device is the only one left. When IAM rate limits a fresh login, the client
receives the wait interval together with the new transaction reference.

### BR-8qs4 — Credential changes preserve one session and invalidate outstanding proofs

Password and email changes must require a current password credential and its proof. Headless
changes must also require `account.credentials.write`. IAM must recheck the account, identity,
address, policy, credential version and session at the time of the write. A completed change must
advance the version, invalidate previous recovery, address and login proofs and close the other
sessions and grants. Password recovery must close all sessions. The version change alone must not
revoke a surviving grant. A closed session must no longer support a code exchange.

#### SC-f2vd — Platform factor management requires recent authentication

A session older than ten minutes requests enrollment, confirmation or removal. IAM requires
reauthentication. Application clients have no platform factor management routes. A factor service
failure is reported as temporary unavailability and does not imply a mail delivery failure.

#### SC-8qs7 — Recovery wins a race against an earlier password check

A user requests recovery twice. Opening the first link returns an invalid-token error. Opening the
second link twice before submission leaves it usable. Only the second link can reset the password.
After that reset, opening either link returns an invalid-token error. A login that checked the
earlier credential cannot create a session after the reset commits. A code issued before the reset
cannot be exchanged.

#### SC-8qs8 — A passwordless user opens account settings

A user who signed in by a one-time code and has no password sees no password or email change form.
Direct submission fails without changing the address or closing a session.

### BR-8qp2 — An account without a password can set one

The session list must report `canSetPassword` when password sign-in is enabled and the identity has
a real email address and no password. Setting a password must require `account.credentials.write`
and an authentication no more than ten minutes old, must apply the realm's requirements for a new
password and must return `password_set`. An identity that already has a password must receive 409
`password_exists`, a phone-only identity or a realm with password sign-in disabled must receive 400
`invalid_request`, and in each case the account must not change. These refusals must come before the
new password is hashed, and the operation must share the per-user limit of account password
attempts. A new password must advance the credential version, so that outstanding address proofs
become invalid, and must keep the current and other sessions.

#### SC-8qp3 — A user who signed in with Google adds a password

A user signed up with Google five minutes ago. The session list reports `canSetPassword` and no
`canChangePassword`. The user sets a password, receives `password_set` and can then sign in with the
email and that password. A second request returns 409 `password_exists`. Eleven minutes after
another sign-in, a user without a password receives 403 `reauthentication_required`.

#### SC-8qp4 — A phone-only user cannot set a password

A user signed up with a phone code and has no email address. The session list does not report
`canSetPassword`, and a direct request returns 400 `invalid_request` without creating a credential.

### BR-8qp5 — An application user edits the profile name

An application realm must let its user replace the first and last name with `account.profile.write`.
The first name is required, the last name may be null to clear it, and each must be trimmed and at
most 80 characters long. The change must return `profile_updated`, must appear in the next userinfo
response and newly issued ID tokens, and must publish an application user change of the first and
last name. With the `profile` scope, userinfo must return the stored first name as `given_name` and
the stored last name as `family_name`, never parts of the display name, and must omit a name that is
not set. The platform realm must not expose this operation: platform profiles change through the
Admin GraphQL API.

#### SC-8qp6 — Renaming the current user

An application user with the name Ann Lee submits the first name Anna and a null last name. The
response is `profile_updated`, userinfo returns the name Anna with `given_name` Anna and no
`family_name`, and subscribers receive an application user update listing the first and last name. A
token without `account.profile.write` receives 403 `insufficient_scope`, an empty first name
receives 400 `invalid_request`, and the platform route returns 404.

### BR-8qs5 — Address replacement protects the previous address

IAM must serialize platform email requests and confirmation with changes to operator assignments and
recheck the assignment at commit. For optional verification without an active operator assignment
IAM must replace a unique normalized email immediately, clear its verified flag, invalidate the user
view and send no message. Otherwise IAM must require available delivery and a unique one-time proof
bound to the realm, user, old address and initiating session. A new request must supersede its
predecessor. Confirmation must recheck session, purpose, validity and uniqueness, mark the new
address verified, and clear the pending request atomically with the change. Cancellation, expiry,
failure and conflict must preserve access through the old address. Before taking write locks for a
change that requires verification, IAM must check the live sender channel. A headless confirmation
URI must have a registered client origin and contain no user information, query or fragment.

#### SC-8qs9 — A browser follows a replacement link

An Admin GET transfers the ticket to a short-lived protected attempt, redirects to a clean page and
leaves the old address in force. No ticket appears in the return URL. Another session of the same
user cannot confirm. An explicit POST from the original session succeeds once. A later sign-in
requires a new replacement request. Completing a local sign-out or signing out on all devices
discards the pending confirmation ticket in the browser, including when remote logout cannot be
confirmed.

#### SC-8qsa — An operator requests a change without delivery

The request cannot replace the verified address. An ordinary user under optional verification can
make an immediate change after proving the current password.

#### SC-8qsd — An application loses its email channel

A user already has a pending replacement. The project still has a sender profile but no enabled
email provider. A new request returns 503 `delivery_unavailable` and leaves the pending address, its
proof and its delivery unchanged.

### BR-8qs6 — Realm proofs stay out of observability

The HTTP and delivery paths must exclude credentials and one-time values from logs, errors and
traces. Diagnostic mode must preserve that boundary for structured credential fields, recovery
paths, query parameters, exception text and fingerprints.

#### SC-8qsb — A provider reports the URL that failed

An exception contains a synthetic reset link, confirmation ticket and authorization code. A
diagnostic request contains an OTP and a verifier. Neither the log nor the reported exception or
transaction contains these values. This includes nested encoded callback URLs, CSRF values, numeric
login codes and error codes that contain a proof. The symbolic error category remains available.

#### SC-s7ac — A rejected credential change

A caller presents an incorrect password. The request outcome is recorded without the submitted
password, access token or session identifier. There is no committed credential change.

### BR-8qs7 — OAuth client authentication precedes token disclosure

The token, introspection and revocation endpoints must require HTTP Basic client authentication.
Basic credentials use a case-insensitive scheme and form decoding. A failed authentication must
count against the same peer limit as headless authentication and return 401 `invalid_client` unless
the limit is exhausted. Introspection and revocation have separate client and peer limits. IAM must
identify a refresh token by its stored key and an access token by its signed type and issuer. A type
hint or punctuation alone must not determine either decision. Inactive tokens must yield only
`active: false` on introspection. Unavailable verification must return 503. IAM must report
unsupported scopes as `invalid_scope` and an invalid resource as `invalid_target`.

#### SC-8qse — An unauthenticated caller requests introspection

An absent client ID, an incorrect secret and a disabled client give the same response. A caller
cannot learn whether a token is active until it authenticates. Exceeding the introspection limit
does not consume the revocation allowance. If the provider applies a limit, the client receives HTTP
429 and the remaining interval in `Retry-After`.

#### SC-8qsf — A client submits an access token with a refresh hint

IAM determines the credential type independently of the hint. A valid access JWT of the client
returns 400 `unsupported_token_type`. An expired JWT, an unknown token, an already closed grant and
a token of another client return 200 without changing any grant. Presenting the original refresh
token of the owning client closes its grant even with an access token hint. Both formats use the
same revocation limits and return non-cacheable responses without a session cookie. A refresh token
containing a dot remains usable for exchange, introspection and revocation.
