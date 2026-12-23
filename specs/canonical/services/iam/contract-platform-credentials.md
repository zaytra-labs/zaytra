---
id: "c9rd"
type: contract
title: Platform user credentials and authorization readiness
service: iam
owners:
  - iam
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/query-authorization-check]]"
implementation:
  - packages/rbac/src/adminGrant.ts
  - services/iam/src/repositories/AuthAccountRepository.ts
  - services/iam/src/authorization/authorizationSnapshot.ts
  - infra/federation/plugins/admin-context/AdminContextClient.ts
  - infra/federation/plugins/admin-context/AdminContextSigner.ts
  - infra/federation/plugins/admin-context/index.ts
  - packages/cache/src/Cache.ts
  - packages/cache/src/types.ts
  - packages/rbac/src/authorization.ts
  - packages/rbac/src/registry.ts
  - packages/request-context/src/adminAccessContext.ts
  - packages/request-context/src/adminContextCodec.ts
  - packages/request-context/src/cache.ts
  - services/iam/src/api/http/admin-context/AdminContextResolver.ts
  - services/iam/src/api/http/admin-context/adminContextHttpPlugin.ts
  - services/iam/src/authorization/AuthorizationPolicy.ts
  - services/iam/src/cache/queries.ts
  - services/iam/src/repositories/auth-session/AuthSessionRepository.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/user/UserRepository.ts
  - packages/admin-contract/src/password.ts
  - admin/src/domains/auth/schemas/common.schema.ts
  - admin/src/domains/profile/modals/change-password-modal/schema.ts
  - services/iam/src/auth/authMethods.ts
---

## Requirements

### BR-c9a1 — Changing credentials requires a valid platform session and the current password

Changing the email or password must verify the user's current password and a valid session belonging
to that user. An application session, another user's session or an expired session must not allow
the change. Every change must require a bearer token and recheck its initiating grant and
`account.credentials.write` under the owner and session locks. A valid session alone cannot
authorize an already revoked grant. An incorrect password must not change credentials or revoke
sessions. Plaintext passwords must not end up in durable workflow inputs or logs. Setting a first
password for an identity without one needs no current password but requires a recent sign-in, as the
realm account contract describes. The account page must then ask only for the new password and its
confirmation.

#### SC-f2vc — The password changes during factor setup

A user supplies the correct password for setup or removal. A concurrent password change commits
before IAM locks the identity. IAM rejects the old proof and leaves the factor unchanged.

#### SC-c9a1 — Incorrect password

A user with a valid session submits an incorrect current password. The operation returns 403
`invalid_credentials`. The credentials and sessions remain unchanged.

#### SC-c9a5 — Invalid session

A user submits another user's or an expired session and the correct password. The operation returns
401 `invalid_token` without changing credentials. The same response applies to an inactive user or
session. An active user without a password credential receives 403 `invalid_credentials` instead.

### BR-c9a2 — Changing the password atomically revokes the other sessions

The new password must contain 8 to 128 characters and be stored only as a hash compatible with
platform sign-in. The credentials change, the revocation of the other sessions and the version bump
of the user, affected sessions and grants must be committed in a single transaction. The current
session and its grants are preserved.

#### SC-c9a2 — Successful password change

After the password change, the new password passes verification and the old one does not. The
current session remains, the user's other sessions are revoked, and the user's cache tag version is
bumped in the same transaction. An email sign-in that checked the previous password before the
change cannot create a session after the change commits.

#### SC-s7pc — A credential update lacks durable evidence

The current password is correct, but Audit cannot acknowledge the pending change. The original
password and the other sessions remain unchanged.

### BR-c9a3 — Changing the email requires re-authentication

The account operation `email/change` must accept `newEmail` and a required `currentPassword`. The
new address is normalized by trimming surrounding whitespace and converting to lowercase.
Verification uses that same normalized address for both the ticket and the recipient. With optional
verification, a regular user can replace it immediately and the new address starts unverified. An
operator or a user subject to mandatory verification must confirm the pending address from the same
active session before it replaces the previous address. A former operator, whose assignment has
expired, is a regular user. Missing or failed delivery keeps the previous login. Successful
replacement must revoke all other sessions, advance the credentials version and invalidate the
user's cache tag. Passwords must stay out of durable inputs.

#### SC-7zre — An operator changes email

IAM returns `verification_required` and keeps the existing verified email. Another session cannot
use the confirmation code. Confirmation from the initiating session applies the new verified address
once and closes all other sessions. A concurrent role change and address confirmation serialize. The
result preserves at least one verified Owner and applies the confirmation only to the original live
account.

#### SC-c9a3 — Normalizing the new email

A regular user under optional verification submits a new address with whitespace and uppercase
letters and the correct current password. The normalized address is stored with
`emailVerified: false`; the interface reports that the address was changed.

### BR-c9a4 — Email stays unique under concurrency

Two platform users must not get the same login email. An application user with the same address must
not prevent the change. A uniqueness conflict within the platform realm must be returned as 409
`email_unavailable`, without partially changing the credentials or sessions of the losing request.

#### SC-c9a4 — Two concurrent changes

Two users simultaneously change their address to the same email. Exactly one request succeeds, the
other receives 409 `email_unavailable`.

#### SC-c9a6 — An application user already has the requested email

A platform user changes their email to an address registered in an application realm. The change
succeeds with the current platform session. The application account and session remain unchanged.

### BR-crb1 — Extension permissions take part in the Admin Context

Only tenant permissions must enter the signed Admin context. IAM must reject an Ops token for tenant
context resolution even when both clients share a signing key.

IAM and the gateway must take into account the registered service resources, including resources of
the client project. Expanding role permissions must preserve the action hierarchy and the
organization and project constraints, regardless of the organization owner or operator flags.

#### SC-crb1 — Regular member permissions on an extension resource

A service registers a new resource and the member role allows writing. The member's Admin Context
allows reading and writing this resource in the selected project, but not administration and not
access in another project or organization. The gateway accepts this context.

#### SC-crb2 — Extension resource of a defineService service

A client project service built with `defineService` registers a resource through the contributions
of its `src/service.ts`. The gateway starts, reads the resource from the generated declaration of
the built service and accepts an Admin Context that grants it, exactly as for a built-in service.

### BR-r9l1 — Application-auth replicas use shared atomic limits

In staging and production, the standard deployment must use a shared atomic rate limit store. If the
configuration is missing or the store is unavailable at startup, the runtime must not become ready.
At runtime, required limits must return `503` when the store fails; exceeding a limit must return
`429` with a retry time.

#### SC-r9l1 — Shared limit across two replicas

Two IAM replicas simultaneously process requests for the same bucket. The total number of allowed
requests does not exceed the window limit; a Redis failure does not turn a required limit into a
local one. A platform email confirmation consumes its own IP bucket and remains available after the
email request bucket is exhausted. The twenty-first confirmation in one hour returns `429 slow_down`
with `Retry-After`. An unavailable store or a concurrent platform configuration change that prevents
resolution returns `503 temporarily_unavailable` for either operation.

### BR-crb2 — The gateway signs only complete, bounded Admin Contexts

User and membership reads used for a new request must check current versions even when a previous
invalidation notification was lost.

IAM must confirm the platform session and its user. Identity without a selection must carry no
organization ownership and contain no permissions. The subject of the context must have the form
`user:<user ID>` for the signer, the verifier and every service that compares it. With a selection,
IAM must verify all supplied keys together and require membership. Project identity must include its
ID, parent ID, name and display name from the same ready project. Operator capabilities must never
enter a tenant context.

A regular context must contain one canonical triple per effective action in the organization and
selected project. IAM must reject duplicates, incomplete action hierarchies and more than 1,024
distinct domain and resource pairs. A version 4 signature must bind TENANT mode, reject operator
fields and carry the highest granted action per pair and the catalog fingerprint. The verifier must
reject a different version or catalog, a repeated pair, an unknown action or resource, or a grant
outside the selection. It must restore exactly the original effective permissions before exposing
the context. The gateway must verify the full compact signature format against a limit of 16,384
ASCII characters for the current request before returning it. Exceeding either limit must return
`503 AUTH_UNAVAILABLE` without a shortened permission set or a substituted exception.

Every request must resolve the credential through IAM and check the current catalog, even when two
requests share a workflow admission timestamp. IAM must mark the result as unsuitable for reuse even
with complete dependencies. A failed resolution must not return an earlier context.

#### SC-crb3 — Both size limits apply independently

IAM accepts 1,024 distinct pairs with all three actions and refuses 1,025 pairs or a duplicate. The
organization grants write on org.profile and admin on project.profile while the selected project
grants read on project.profile. All three remain distinct after verification. A change of catalog at
a consumer causes rejection even if the request has an owner exception. With fewer grants and longer
UTF-8 fields, the gateway accepts a signature of exactly 16,384 characters. Increasing the request
ID past the limit fails even when the previous request succeeded.

#### SC-crb4 — A second process receives no invalidation notifications

Two equivalent requests for P each resolve from the source, including after a change to the session,
user, organization, project or project name. An incomplete reply with only a user version cannot
seed reuse. A signed context continues to describe its issuance until expiry, but fresh
authorization and live project reads observe the committed state. A rename does not rebind the
issued ID to another project.

#### SC-crb5 — A changed catalog invalidates an otherwise current value

A deployment changes the effective system grants while tenant data stays the same. The gateway
resolves the next request independently, even if a request for the previous catalog is still in
progress. An incompatible resolver response fails before signing.
