---
id: "lv40"
type: contract
title: Live OAuth authorization and revocation
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-ownership]]"
  - "[[specs/canonical/services/iam/workflow-user-update-profile]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-realm-account]]"
  - "[[specs/canonical/services/iam/contract-platform-credentials]]"
implementation:
  - services/iam/src/repositories/lifecycle/admission.ts
  - packages/rbac/src/adminGrant.ts
  - e2e/tests/platform/account-workflows.spec.ts
  - infra/federation/gateway-admin.config.ts
  - infra/federation/plugins/admin-context/AdminContextClient.ts
  - infra/federation/plugins/admin-context/AdminContextSigner.ts
  - infra/federation/plugins/admin-context/AdminRequestHeaders.ts
  - infra/federation/plugins/admin-context/index.ts
  - packages/broker-contracts/src/actions/iam.ts
  - packages/cache/src/tags.ts
  - packages/request-context/src/adminAccessContext.ts
  - packages/request-context/src/cache.ts
  - services/iam/migrations/domains/0900_authentication/0903_authentication__grant_policy.sql
  - services/iam/migrations/domains/0900_authentication/0904_authentication__session_detachment.sql
  - services/iam/src/actions/index.ts
  - services/iam/src/api/graphql-admin/contextMiddleware.ts
  - services/iam/src/api/http/platformEmail.ts
  - services/iam/src/api/openapi.ts
  - services/iam/src/api/http/admin-context/AdminContextResolver.ts
  - services/iam/src/api/http/admin-context/adminContextHttpPlugin.ts
  - services/iam/src/api/http/application-auth/applicationAuthHttpPlugin.ts
  - services/iam/src/api/http/application-auth/oauthMetadata.ts
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthHeadlessController.ts
  - services/iam/src/auth/auth.ts
  - services/iam/src/auth/applicationOAuthClaims.ts
  - services/iam/src/auth/exchangeContext.ts
  - services/iam/src/auth/grantBinding.ts
  - services/iam/src/auth/grantExchange.ts
  - services/iam/src/auth/realmJwt.ts
  - services/iam/src/auth/tokenKey.ts
  - services/iam/src/auth/tokenResponse.ts
  - services/iam/src/auth/verifyRealmJwt.ts
  - services/iam/src/auth/scopedDrizzleAdapter.ts
  - services/iam/src/cache/queries.ts
  - services/iam/src/kernel/Kernel.ts
  - services/iam/src/kernel/types.ts
  - services/iam/src/repositories/ApplicationTokenValidationRepository.ts
  - services/iam/src/repositories/ApplicationAuthConfigurationRepository.ts
  - services/iam/src/repositories/ApplicationOAuthClientRepository.ts
  - services/iam/src/repositories/AuthAccountRepository.ts
  - services/iam/src/repositories/application-user/ApplicationUserRepository.ts
  - services/iam/src/repositories/auth-session/AuthSessionRepository.ts
  - services/iam/src/repositories/auth-session/lockSessions.ts
  - services/iam/src/repositories/realmPolicy.ts
  - services/iam/src/repositories/user/UserRepository.ts
  - services/iam/src/resolvers/admin/UserMutationResolver.ts
  - services/iam/src/resolvers/admin/UserQueryResolver.ts
  - services/iam/src/scripts/user/GetCurrentUserScript.ts
  - services/iam/src/services/ApplicationTokenValidationService.ts
  - services/iam/src/services/PlatformEmailVerification.ts
  - services/iam/src/workflows/CacheMutationWorkflows.ts
---

## Requirements

### BR-lv41 — The resource owner selects the accepted token

A selected tenant must be open for ordinary access. An application token must pass a live check of
its owning organization even if the token predates a hold or cutoff. An unrelated project hold must
not affect organization-wide application access.

The caller must select the expected realm, issuer, resource and client policy independently of the
presented credential. IAM must require a signed, unexpired `at+jwt` from that realm. Its issuer,
single audience, actor type, application identity when applicable, subject, client, authorized
party, session, token family and scopes must agree with the selected resource and authorization. An
application service must prove its relationship to the owning application. The Admin gateway must
accept only the platform user of the system Admin client. IAM must retrieve the current profile,
membership, ownership and permissions for the requested selection. Ops must require its own client,
issuer and audience and must work without a project.

The historical ownership lookup used by Media cleanup must never supply a live authorization
decision.

#### SC-lv41 — A platform user has no organization

The user opens Admin before creating an organization. The gateway passes the authenticated subject
(`user:<user ID>`) and session to the subgraph without a project. The user can read
`Query.currentUser` and update their profile through `Mutation.userUpdate` without selecting an
organization. An application access token, ID token, code, refresh token or internal session
credential fails before any profile lookup. The gateway reports `TOKEN_INVALID` for the application
access token. Claims signed for another issuer or resource fail even if the public key matches.

### BR-lv42 — An unavailable check must fail closed

Validation must distinguish an active identity, an invalid credential with a reason, and an
unavailable dependency. IAM must return HTTP 503 when it cannot complete a required check. It must
preserve HTTP 429 and the retry interval when the caller reaches a limit. Introspection must expose
only `active: false` for an inactive credential. A transient failure must never become an inactive
result, an authorization decision, a cached failure or a session termination.

#### SC-lv42 — A required store fails and recovers

The user has a working session. The next grant or signing key read fails. UserInfo, account,
introspection and Admin requests that need that read return 503 without clearing credentials. The
first request after recovery succeeds with the original token.

### BR-lv43 — Every authorization observes committed revocations

An effective hold or deletion cutoff must be observed across replicas at selection, application
sign-in, exchange, refresh, request validation and admission of new work. These checks must preserve
revocation, sign-out and already admitted effects.

Ops must check the assignment, role epoch, original grant, session and effective capability on each
request and again before committing a privileged effect.

The gateway must resolve each presented bearer through IAM. IAM must check live authority for every
request, including when general caching is enabled. A request starting after a revocation commits
must never succeed with the closed authorization, on any replica. An earlier request may finish
without replay. Context dependencies must cover the realm, client, user, session, grant and any
applicable consent, organization and project. IAM must bind a selected project to its current
organization, ID and name in the authorization snapshot. The gateway must reject an incompatible
RBAC catalog before signing. The compact signature must carry the live grant ID, scopes, expiry
source and deadline. A context must never be reused across requests or remain valid past the
earliest token, grant or session expiration.

The gateway must capture the command admission time once per request from its own clock. A client
cannot select a command window by supplying a timestamp header. Admission time must never extend the
lifetime of a credential or grant.

An operator assignment must stop authorizing requests, refreshes and new sessions at its expiry,
without a revocation command. Every check that binds a session to a role epoch must also check the
expiry with the clock of the database. A session that is updated after its assignment was removed or
replaced must end.

#### SC-lv43 — A stale read finishes after the change

An earlier resolution is still running while another replica revokes the grant. A subsequent request
is denied immediately, even when invalidation signals are lost. Finishing the earlier read cannot
restore access. The same outcome holds with general caching on and off.

### BR-lv44 — Explicit revocation is bound to the authenticated client

The revocation endpoint must close the grant of the client's refresh token, including all
successors. It must return 200 without mutation for an unknown token, a different client's token or
an already closed grant. A valid access JWT of the client must return 400 `unsupported_token_type`.
Only a trusted IAM command may explicitly close a grant by identifier. Session termination and
consent withdrawal must cover grants without refresh credentials.

#### SC-lv44 — Two grants share one device

A client revokes the predecessor of a rotated token. Its successor and JWT immediately fail. The
second grant remains active until the same device logs out. Repeating logout is harmless. A grant
issued without offline access can be closed by its identifier in the owning realm. When the device
belongs to an operator whose role is replaced, every grant on the old Ops device ends together. No
cached device list restores the old role.

#### SC-lv53 — A session has a rotated refresh token

Deleting a session with a grant and multiple refresh records must succeed independently of
constraint creation order. The grant is revoked. Both refresh records retain the original realm,
owner and lineage and clear only their session reference. No active token survives the deletion.
Deleting the owner of an OAuth client preserves the client and clears only its owner reference.

#### SC-s7lv — A revoked family stays closed across journal recovery

The owner client revokes an active token family while the security journal is unavailable. Restoring
journal access does not make the revoked family valid again.

### BR-lv45 — Single use and protective revocation

IAM must authenticate the client before inspecting the submitted credential. Each code and each
refresh token must be redeemable at most once. Replaying a redeemed code or a refresh token ended by
rotation or final consumption must close only its originating live grant. IAM must commit that
decision and its dependency versions before returning 400 `invalid_grant`. The replay window lasts
until the grant closes or expires, even when the spent credential expires earlier. An unused expired
credential or a credential for an inactive grant must fail without a protective revocation. The
first unsuccessful exchange must not prevent a later valid exchange of the same proof. The
provider's token endpoint must be reachable only through this exchange. A direct HTTP or server API
call must be refused as not found without consuming the proof.

#### SC-lv45 — Two replicas exchange the same proof

Concurrent code or refresh exchanges produce one issuance. The loser observes a consumed proof. A
subsequent check of the winning token fails. Other grants of the same subject and client survive. A
direct call to the provider's token endpoint is refused and leaves the code redeemable through IAM.

#### SC-lv56 — The credential and grant expire at different times

A spent refresh expires while its grant is active. Reusing it invalidates all descendants and signed
access tokens of that grant. In a separate authorization an unused token expires, including while
its exchange is waiting to claim it. Its exchange fails without invalidating the existing access
token. At the grant deadline, replaying either credential or the redeemed code returns
`invalid_grant` without changing the retained history or advancing dependency versions. The same
holds for a closed grant issued without refresh.

### BR-lv46 — Removed authority cannot be restored by a policy expansion

The active client, resource, subject, session and grant must authorize all issued scopes. A client
requiring consent must retain the matching approval for that user and resource. Trusted
`skipConsent` may omit the consent record. A policy reduction must permanently close grants that
exceed the new authority in the same transaction.

#### SC-lv46 — The client regains a removed permission

A client, resource or consent loses one scope. Every affected grant stops authorizing requests and
refresh. Restoring the scope leaves those grants closed. A narrower sibling grant survives. Deleting
a resource closes its grants and their tokens even when its client links disappear in the same
transaction. Recreating the resource and links under the same identifier permits a new authorization
and leaves earlier grants closed.

### BR-lv47 — Rotation, revocation and credential changes are atomic

Changes for one owner must serialize against session creation and lock identities, sessions and
grants in that order, by stable ID within each group. Organization closure must follow the same
order for each application realm and invalidate the affected realms, sessions and grants.
Application creation and provisioning must serialize with organization closure. If creation commits
first, closure must include the new realm. If closure commits first, creation must fail. IAM must
check the source and ownership again before the write. Opening a recovery link must leave all grants
intact. Submitting a new password must recheck the ticket and its recipient even if the link was
valid when opened. Rotation must claim exactly one live predecessor in the expected realm and grant,
issue at most one successor and sign the response in one transaction. The source must still be
unexpired at the conditional write. The verified signed claims, resource, response and stored
lineage must agree before commit. A failed issuance must roll back consumption, successor creation,
credential changes and tag updates. A replacement must not restore any scope removed in an earlier
exchange. Each deadline must be the earliest applicable provider, session or grant deadline. IAM
must return the remaining whole seconds for both tokens using the same instant immediately before
forming the response.

#### SC-f2va — Factor changes revoke both platform sessions

An operator changes their authenticator while signed in to Admin and Ops. Confirmation or removal
closes all sessions and grants atomically, including the replacement session created by the
provider. Neither client can refresh its old grant.

#### SC-lv47 — Refresh and explicit revoke overlap

If rotation commits first, revocation closes the successor. If revocation commits first, the
exchange returns `invalid_grant` without creating a successor. Neither order leaves usable tokens.

#### SC-lv48 — Offline access has a deadline

Refresh cannot expand scope, change the resource, or continue an expired session. A session or grant
whose deadline has passed in PostgreSQL is inactive even if the IAM clock lags. Account changes must
check the session deadline after acquiring device locks, including operations that require no
password. A successful exchange limits the successor and JWT to the earlier session and grant
deadline. The signed access expiry equals `expires_at`. Signing and storage time reduce both
lifetimes. When `expires_at` is 130 and the response instant is 103.2, `expires_in` is 26. One
remaining second is sufficient. Less than one whole access second aborts issuance. A live refresh
with a fractional second left gives `refresh_token_expires_in` of zero. An expired successor aborts
issuance. A response without a refresh token omits its lifetime. When the effective refresh lifetime
runs out before Admin can store a rotation, the browser must return to sign-in. Admin clears the
expired cookie. Retrying cannot extend the original deadline.

#### SC-lv54 — The last refresh has no successor

The client removes `profile` and keeps `offline_access`. Further exchanges retain that narrower
scope. In another grant it removes `offline_access` and receives a replacement. The replacement
carries the reduced scope and can be exchanged once for an access token alone. If the exchange that
removes offline access returns no replacement, the presented token is consumed immediately. In both
cases the grant remains live. If two replicas accept the final token concurrently only one issues a
JWT, and replay closes that grant. Failure to record the dependency change leaves the final token
usable and returns no credential.

#### SC-lv55 — Revocation after final consumption

In two otherwise identical authorizations the owner revokes the rotated predecessor in one and the
last consumed token in the other. Each revocation invalidates the last JWT of its own grant.
Repeating a revocation returns 200. Other authorizations on the same device remain active.

#### SC-lv49 — A delayed account command arrives after another login

Revoking other devices preserves the initiating device and all its grants. Revoking all devices
includes the initiating one. Both commands terminate detached credentials. A retry from the closed
session cannot remove a later login. A command with a revoked grant cannot change credentials. When
IAM declines a device revocation, Admin reports the refusal and leaves the devices intact. Signing
in again leaves the target device active. The user explicitly confirms revocation of that device.
IAM applies this new decision once. A targeted command identifies exactly one device.

#### SC-lv50 — Issuance fails after the predecessor was selected

A successor insert, signing operation or dependency journal write fails. The response contains no
new credential. Whether signing fails before or after the successor insert, no pending provider
write may outlive rollback. The original token remains usable and a later successful exchange
creates exactly one successor.

### BR-lv51 — The gateway distinguishes failed identity from unavailable selection

Cross-mode credentials must fail authentication regardless of the supplied selection.

A missing bearer must preserve the anonymous behavior of public operations. An invalid bearer must
fail before execution. The gateway must sign only a context confirmed by IAM and subgraphs must
reject a direct bearer as a source of identity. Only a verified, expired access token may produce
401 `TOKEN_EXPIRED`. Other identity failures must distinguish `TOKEN_INVALID`, `SESSION_INVALID` and
`GRANT_REVOKED`. A member selecting a suspended tenant must receive 403 `TENANT_SUSPENDED`. Other
unavailable selections after successful identity validation must return 403
`ADMIN_CONTEXT_SCOPE_INVALID`. The response must withhold upstream diagnostics and credentials. If
the confirmed authority expires before dispatch, the gateway must reject the request with the
identity error corresponding to the limiting deadline. A failure to authenticate the gateway to its
resolver must return 503 `AUTH_UNAVAILABLE` to the caller. The gateway must check expiry at dispatch
even when the workflow admission timestamp precedes the authorization deadline.

#### SC-lv51 — The selected project is no longer available

The request fails before its mutation executes. Retrying a read without the selection succeeds with
the same token. A subsequent grant revocation returns 401 on a fresh request with or without the
selection. A dependency outage returns 503 `AUTH_UNAVAILABLE` and a limit returns 429 `RATE_LIMITED`
with its retry interval. The same unavailable response hides a resolver credential mismatch.

#### SC-lv52 — Authorization expires before the request reaches a subgraph

IAM verifies a valid token. Before dispatch, the access token reaches its deadline and the request
ends with 401 `TOKEN_EXPIRED`. If the session or grant limits the remaining authorization instead,
the gateway returns 401 `SESSION_INVALID` or `GRANT_REVOKED` respectively. No business operation
executes. The gateway marks a rejection before execution with `X-Zaytra-Execution: rejected`. The
client only attempts a refresh for the expired access token. An invalid access token prevents
further requests with that token. An explicit recovery still compares the new login to the last
verified login before any caller may resume work.
