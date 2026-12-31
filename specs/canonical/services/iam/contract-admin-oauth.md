---
id: "a5rx"
type: contract
title: Admin sign-in and session recovery
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
  - "[[specs/canonical/services/iam/contract-realm-account]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/shared/embedded-authentication]]"
related_adrs:
  - "[[specs/docs/adrs/admin-platform-oauth]]"
api:
  - platformgetHeadlessConfiguration
  - platformstartHeadlessTransaction
  - platformlogoutUserHeadless
  - platformverifySecondFactor
  - platformsignInUserHeadlessPassword
  - platformsignUpUserHeadlessPassword
  - platformrequestUserHeadlessPasswordReset
  - platformresetUserHeadlessPassword
  - platformopenUserHeadlessPasswordResetLink
  - platformresendUserHeadlessVerificationEmail
  - platformopenUserHeadlessEmailVerificationLink
  - platformsendUserHeadlessEmailOtp
  - platformverifyUserHeadlessEmailOtp
  - opsgetHeadlessConfiguration
  - opsstartHeadlessTransaction
  - opslogoutUserHeadless
  - opsverifySecondFactor
  - opssignInUserHeadlessPassword
  - opssignUpUserHeadlessPassword
  - opsrequestUserHeadlessPasswordReset
  - opsresetUserHeadlessPassword
  - opsopenUserHeadlessPasswordResetLink
  - opsresendUserHeadlessVerificationEmail
  - opsopenUserHeadlessEmailVerificationLink
  - opssendUserHeadlessEmailOtp
  - opsverifyUserHeadlessEmailOtp
implementation:
  - services/iam/migrations/domains/1200_authentication/1201_authentication__session_factor.sql
  - packages/auth/src/react/components/enrollment-details.tsx
  - services/iam/src/auth/accountCommands.ts
  - services/iam/src/repositories/auth-session/lockSessions.ts
  - admin/src/graphql/apollo-provider.tsx
  - infra/federation/plugins/admin-context/AdminRequestHeaders.ts
  - infra/federation/plugins/admin-context/AdminContextClient.ts
  - infra/federation/plugins/admin-context/index.ts
  - services/iam/src/api/http/admin-context/AdminContextResolver.ts
  - services/iam/src/api/http/admin-context/adminContextHttpPlugin.ts
  - services/iam/src/api/http/application-auth/headless/ApplicationAuthorizationContextService.ts
  - admin/src/server/auth/platform-auth.ts
  - packages/auth/src/server/handler.ts
  - packages/auth/src/server/cookies.ts
  - packages/auth/src/server/iam.ts
  - packages/auth/src/server/config.ts
  - packages/auth/src/core/client.ts
  - admin/src/proxy.ts
  - admin/src/server/hosts/index.ts
  - admin/src/domains/auth/client.ts
  - admin/src/domains/auth/protocol.ts
  - admin/src/domains/auth/components/session-provider.tsx
  - admin/src/domains/auth/components/session-boundary.tsx
  - admin/src/domains/auth/components/auth-guard.tsx
  - admin/src/domains/auth/components/auth-provider.tsx
  - admin/src/domains/auth/components/recovery-page.tsx
  - admin/src/domains/profile/page/profile-page.tsx
  - admin/src/domains/profile/page/two-factor-settings.tsx
  - services/iam/src/auth/AuthOperations.ts
  - services/iam/src/repositories/AuthAccountRepository.ts
  - admin/src/domains/workspace/layouts/project-layout.tsx
  - admin/src/domains/workspace/layouts/project-provider.tsx
  - admin/src/domains/workspace/hooks/use-organization.ts
  - admin/src/registry/client.tsx
  - admin/src/graphql/apollo-client.ts
  - admin/src/graphql/auth-link.ts
  - packages/service-config/src/admin-shell.ts
  - packages/service-config/src/schema.ts
  - packages/zaytra/src/bin/runtime.ts
  - services/iam/src/api/graphql-admin/schema/user.graphql
  - services/iam/src/resolvers/admin/UserMutationResolver.ts
---

## Requirements

### BR-f2zr — Protect a platform account with an authenticator

A platform user with password sign-in may enroll an authenticator from a fresh session using their
current password. Only that session may confirm setup with a valid authenticator code. Admin must
display the setup key and single-use backup codes only during enrollment. Confirmation and
password-authorized removal must end all sessions. Application identities are independent.

#### SC-f2zv — Unconfirmed sign-out after a factor change

Admin loses the response to confirmation or removal. It clears the local login and email proof,
reports that sign-out could not be confirmed and requires a new sign-in. A rejected password or
invalid code leaves the session available for another attempt.

#### SC-f2zs — Set up the second factor

The user enters their password, saves the backup codes and scans the QR code. Until a valid code is
confirmed the factor is inactive. Another session cannot confirm the setup. After confirmation, all
devices require a new sign-in.

#### SC-f2zt — Complete a challenge before starting a session

A correct password for an enrolled account yields only a challenge on the same headless attempt. An
email code or a social login alone cannot open a session. A valid authenticator or unused backup
code completes the original authorization. A consumed attempt or backup code cannot complete another
authorization.

#### SC-f2zu — Remove an authenticator after recovery

With optional MFA, the user signs in with a backup code and confirms their password to disable the
factor. All devices are signed out. A new password sign-in completes without the old factor.

#### SC-s7mf — A pending challenge does not authenticate the browser

The password step opens a second-factor challenge. The security history shows the challenge and
records the subsequent verification separately. A temporary provider session does not establish a
completed sign-in.

### BR-a5p1 — A platform login belongs to its browser and client

Admin must isolate encrypted host-only refresh and attempt cookies, in-memory access tokens, logout
and renewal from other clients. This isolation also applies when Admin and Ops share a server. The
request host selects the client. Any other host receives a 404 response. Hosts are compared without
case, a trailing dot or the default port of the scheme, so another spelling of a configured host
selects the same client. Admin must bind headers to the router selection. After resolving a project
name, Admin must pin its canonical ID alongside the organization ID. A stale ID after a rename must
fail closed.

Admin must start headless transactions with its own client credentials and use authorization code
with S256 PKCE. The server must bind the state, nonce, redirect, issuer, resource and verifier to
one short-lived browser attempt. It must check the authorization response and signed tokens before
accepting a login. Only a local path may be used for return navigation. The client secret,
verification proofs and refresh token must stay out of public configuration, browser storage
accessible to scripts, logs and redirects. Each client must bind an explicit decision for offline
access to the originating attempt.

#### SC-op67 — Two independent clients

IAM rejects an Ops callback on the Admin hostname even when the ports differ. An authorization code
or refresh token for one client fails on the other. A refresh request on the Admin host never reads
the Ops cookie, and the Admin server answers it with the Admin client only. Replacing an operator
assignment closes the old Ops session and leaves the Admin session active.

#### SC-a5p1 — Two replicas handle one login

A user agrees to remain signed in. One server begins the attempt and another finishes it. A callback
without the original browser state, with a different issuer, or with a consumed code cannot
establish a second session. A missing refresh token fails the login. A failed browser callback
returns to the sign-in page without leaving an authorization code in the URL. Starting a fourth
attempt replaces the oldest of three unfinished attempts. Returning from a social redirect cannot
reuse the transaction sent to the provider. An attempt to start a browser redirect to an IAM sign-in
page fails before the server creates a transaction.

#### SC-a5p5 — The user requests a password reset

A recovery attempt can only request a reset link. It requests no offline access and cannot sign the
user in. Opening the link moves its proof into a short-lived HttpOnly cookie and redirects to a
clean URL. Opening an expired, replaced or spent link takes the user to the invalid-link page
without showing the new password form. If cookie processing or configuration fails, password and
address confirmation links redirect to their respective error pages without the proof. Only a
separate form submission changes the password. A successful reset invalidates the previous sessions.
Signing in by email code uses a new authorization attempt. When email code is the only sign-in
method, submitting the email field with Enter requests a code without requiring a password. After
recovery, neither Admin nor an Ops client can renew a previous session.

### BR-a5p2 — Each origin controls its own browser session

All browser POST requests must have the configured Origin, the `X-Zaytra-Auth: 1` header and a JSON
content type. A supplied fetch site must be same-origin. Responses must prohibit caching. The
encrypted, authenticated HttpOnly cookie that holds the credentials must be scoped to `/api/auth`,
restricted to the host, SameSite Lax and Secure on HTTPS. Its lifetime must stay within the IAM
deadline. A separate session presence cookie on `/` holds no token; it only tells page requests that
a session exists.

#### SC-a5p2 — Initial recovery

The first refresh needs no prior page visit. A request from a sibling origin or a simple form is
rejected before IAM is contacted. A missing or invalid cookie leads to sign-in. Unknown API requests
including the bare prefix get JSON 404. When an external ingress is configured, its verified client
address takes precedence over the integrated launcher's peer address.

### BR-a5p3 — Recovery and retry respect the login boundary

A selected tenant returning TENANT_SUSPENDED must clear the unavailable selection without ending the
platform session. The client must not replay the failed operation in another scope.

Each mode must discard stale results on identity changes and notify same-origin tabs without
credentials.

Only the current page may retain access tokens in memory. All consumers must share a pending
refresh. Leaving the page must not cancel a refresh that has started. Only a proven rejection before
execution due to expiry can automatically retry a mutation once under the original identity and
session. A partial GraphQL result or uncertain network outcome must never replay a write. Revocation
ends the login. Invalid selection clears the selection and dependent data while preserving the
login.

#### SC-a5p3 — Identity changes during refresh

With or without browser lock support, concurrent callers on one page receive the same resolved
authorization after one refresh. After a reload, expiry or verified pre-execution refusal, IAM
returns a token for a different subject or session. Pending operations stop, stale results cannot
populate the cache, and the page loads the current user without a selected tenant. A lost rotation
response requires an explicit retry and may require a new login. Two tabs spend the same refresh
token concurrently. One exchange succeeds, the other ends that authorization and another recovery
requires sign-in. The user reloads the page while a refresh runs and stays signed in. A delayed
response from the previous login cannot resume a command after the same user signs in again.

#### SC-a5p7 — Direct navigation to a project extension

A user opens a project module on a fresh page. The shell restores the login and loads
`Query.currentUser` without a selection. It resolves `Query.organization(by: { name: $name })`
without sending a previous tenant selection or requesting membership. It uses the returned ID to
select the organization before loading membership and checking `Query.currentProject`. Only then may
it load extension descriptors with that organization's ID and the selected project name. Switching
projects cannot reuse a previous project's descriptors.

### BR-a5p4 — Logout and account changes use live IAM authority

Logout must end only the session for the selected mode.

The platform account API must handle credential changes and device management. The account page must
list the signed-in devices, mark the current one and offer revocation only for the others. The
GraphQL user update accepts only the profile operation. Explicit logout must clear the local login
and tenant data. The user must see whether IAM confirmed revocation. A refused remote revocation
requires a new decision after reauthentication. Admin must ask for that reauthentication in place,
with the reverification of the embedded authentication components, and keep the page and its login.
An account without a password must be offered to set one without asking for a current password. The
account page must say that deleting the account is unavailable instead of offering an action that
the platform does not have.

The Ops console must use the same confirmation in place when IAM requires a recent sign-in for a
write or for the disclosure of a payload. The list of Ops devices must not include sessions of an
expired operator assignment.

#### SC-a5p4 — The user signs out from a device

IAM closes the device identified by the refresh token. Reloading cannot restore that session. If IAM
cannot confirm the command, the page still clears local access and shows an unconfirmed logout. An
invalid password or denied remote command cannot be presented as success. When IAM refuses to sign
out all devices because the sign-in is old, Admin asks the user to sign in again in a dialog. The
devices stay signed in until the user chooses to sign them out again.

#### SC-a5p6 — The user changes credentials on the current device

Changing the password ends the other sessions. After IAM confirms the new email address, Admin reads
the current user again. The new credentials work after logout and the old page cannot use the
previous login to complete a pending request. A user who has only signed in with email codes sets a
first password and is not asked for a current one.

### BR-f8rq — A required factor must be verified for this sign-in

When MFA is required, password sign-in alone must never authorize Admin or Ops. An account without a
factor must be able to enroll after proving the password. Only that short-lived session and rotating
transaction may confirm first enrollment. The client must display locally rendered setup material
once, with no grant, session credential or provider cookie. The user must sign in again after
confirmation. Changing a factor must not upgrade the setup session. The account must not disable a
required factor.

#### SC-f8rq — Enroll from the operator login

The operator starts with a password and no factor. Another browser and an application client cannot
confirm the setup. The first client displays an authenticator key and recovery codes. A valid TOTP
confirms enrollment and retires setup sessions. Only a new password challenge completed through the
provider with a valid TOTP or unused backup code issues an authorization code.

#### SC-f8rv — An Owner changes enforcement while clients are signed in

A password-only session, old access token, refresh token and unexchanged code cannot retain access
after installation. A previously verified session retains its normal expiry. Email codes and social
sign-in cannot replace a required challenge. A setup session stays restricted if the policy is
relaxed. An enrolled account continues to receive a challenge under the optional policy.
