---
id: "71zr"
type: contract
title: IAM authentication realms and platform administration
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
api:
  - requestPlatformEmailVerification
  - confirmPlatformEmailVerification
  - Mutation.applicationCreate
  - Mutation.applicationUpdate
implementation:
  - services/iam/migrations/domains/1200_authentication/1201_authentication__session_factor.sql
  - services/iam/src/repositories/organization/capacity.ts
  - services/iam/src/workflows/application-update/dto/ApplicationUpdateWorkflowDto.ts
  - services/iam/src/workflows/application-update/ApplicationUpdateWorkflow.ts
  - services/iam/src/__tests__/application-command.integration.test.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/migrations/domains/0900_authentication/0900_authentication__shared_storage.sql
  - services/iam/src/auth/authProofs.ts
  - services/iam/src/auth/credentialOperation.ts
  - services/iam/src/auth/providerSession.ts
  - services/iam/src/auth/realmJwt.ts
  - services/iam/src/auth/oauthStorage.ts
  - services/iam/src/services/AuthDeliveryPort.ts
  - services/iam/src/services/DurableAuthDelivery.ts
  - services/iam/src/infrastructure/notifications/PlatformDeliveryAdapter.ts
  - services/iam/migrations/domains/0900_authentication/0902_authentication__delivery.sql
  - services/iam/migrations/domains/0900_authentication/0905_authentication__proof_purpose.sql
  - services/iam/src/auth/AuthScope.ts
  - services/iam/src/auth/AuthRealmFactory.ts
  - services/iam/src/auth/auth.ts
  - services/iam/src/auth/authMethods.ts
  - services/iam/src/auth/AuthOperations.ts
  - services/iam/src/auth/socialOperations.ts
  - services/iam/src/kernel/Kernel.ts
  - services/iam/src/repositories/Repository.ts
  - services/iam/src/repositories/models/auth.ts
  - services/iam/src/repositories/models/application-auth.ts
  - services/iam/src/repositories/ApplicationAuthConfigurationRepository.ts
  - services/iam/src/repositories/ApplicationOAuthClientRepository.ts
  - services/iam/src/repositories/ApplicationTokenValidationRepository.ts
  - services/iam/src/services/ApplicationAuthKeyring.ts
  - services/iam/src/services/ApplicationAuthSecretService.ts
  - services/iam/src/services/ApplicationAuthSecretRotationService.ts
  - services/iam/src/services/ApplicationAuthAuditService.ts
  - services/iam/src/services/ApplicationAuthRateLimiter.ts
  - services/iam/src/auth/platformBootstrap.ts
  - services/iam/src/auth/scopedDrizzleAdapter.ts
  - services/iam/src/auth/grantExchange.ts
  - services/iam/src/repositories/realmPolicy.ts
  - services/iam/src/repositories/user/AuthUserRepository.ts
  - services/iam/src/repositories/user/lockIdentityProfiles.ts
  - services/iam/src/repositories/application-user/ApplicationUserRepository.ts
  - services/iam/src/repositories/user/UserRepository.ts
  - services/iam/src/workflows/FileReferencesCleanupWorkflow.ts
  - services/iam/src/services/PlatformEmailVerification.ts
  - services/iam/src/operator.ts
  - packages/cli/src/commands/iam.ts
  - services/iam/src/api/http/platformEmail.ts
  - packages/cli/src/commands/iam.ts
---

## Requirements

### BR-7zr1 — One platform and one realm per application

IAM must establish one platform realm before serving traffic, independently of any organization. Its
policy, confidential clients, per-client audiences and approved callback URLs must agree across
replicas. A conflicting configuration or failed provisioning must stop readiness without disclosing
secrets. Installing the shared schema over existing identities or authentication data must stop
before any destructive change.

#### SC-7zr1 — Concurrent first startup

Two replicas initialize an empty installation concurrently. Both resolve the same realm, resource
and client. The platform client uses HTTP Basic, requires PKCE and skips consent. A restart
preserves all three identifiers and the stored client secret hash.

#### SC-7zr2 — Failed or conflicting provisioning

Client creation fails and no partial platform remains. After a successful retry, another replica
supplies a different client secret or callback list. That replica fails readiness and the previous
configuration remains intact.

### BR-7zr2 — Creation, access and deletion follow the realm boundary

Each application, including an application managed by a service, must acquire its own realm and
policy atomically. Disabling or archiving the application must immediately stop authentication and
revoke its outstanding access. Organization holds and a deletion cutoff must deny live access while
preserving revocation and the realm for recovery. Only purge removes the organization's realms.
Unrelated applications and platform sessions must remain independent. Tenant operations must never
select or modify the system client.

#### SC-7zr3 — An organization owns two applications

Before archiving, the administrator pages through `Application.users` and `Application.oauthClients`
for the first application. Both lists remain scoped to that application even when the second belongs
to the same organization.

Archiving one application removes its active sessions. The second application and the platform still
accept their own credentials. A deletion request suspends both realms. Purge removes them. The
platform continues to work. A retained session history record keeps its realm and owner after the
session reference is cleared.

### BR-7zr3 — A login identity has one profile of the appropriate kind

Each new application identity must consume one `iam.applicationUsers` place across all realms of the
organization. Registration and import must serialize admission with creation. Deleting the identity
must release it. Platform users, existing sign-ins and token exchanges must consume none.

The normalized login address, its verification state, phone number and status must have one
authoritative value for each identity. A normalized email and a populated phone number must each be
unique within their realm. An identity and its matching profile must be created together, including
password, social and OTP registration. No session may exist without an active identity and matching
profile. Linked platform and application profiles confer no additional access. Updating or deleting
one identity or unlinking an account must allow other users in that realm to sign in concurrently.

The platform profile must store the avatar file and its attachment identity together or leave both
absent. An external provider image must remain independent of that attachment.

#### SC-7zr4 — Identical contact details

A platform user and two application users register the same email and phone number in distinct
realms. Each sees only the account, sessions and profile of the current realm. A second use within
one realm fails. An application identity cannot join an organization as a platform member.

#### SC-7zr5 — A profile write fails

Registration fails while writing the profile. No identity or session remains. Retrying creates one
complete identity with the original external user ID representation.

#### SC-7zr6 — Membership prevents deletion

A user with a live membership cannot be deleted. Blocking the user closes their sessions and leaves
membership intact. The owner transfers ownership or waits for organization purge before removing the
membership and the account.

#### SC-7zrj — Concurrent sign-in during a profile change

One transaction updates a profile, unlinks a provider account or deletes an identity. A second
transaction creates a session for a different user in the same realm before the first commits. When
platform email confirmation races a block, both operations follow the same order of access to the
account. A completed block prevents a pending verification from activating the account.

#### SC-i4au — Import races registration

An import and a registration in different applications compete for one organization place. Only one
identity and matching profile commit. A platform account can still be created. After the successful
identity is deleted a new registration succeeds.

### BR-7zr4 — A grant binds one authorization to one owner and client

Platform grants must pair zaytra-admin with urn:zaytra:admin and TENANT, and zaytra-ops with
urn:zaytra:ops and OPERATOR. Code exchange and refresh must reject crossed tuples. An Ops session
must expire within two hours and require an active verified assignment.

Every code exchange must bind the realm, client, authorization code, user, session, resources,
scopes, expiry and applicable consent to a unique authorization. A signed access token must depend
on the live grant even when there is no refresh token. Refresh secrets must be stored as hashes. A
grant must have at most one unspent refresh token and each refresh token must have at most one
successor. Completion time and reason must be immutable. The only reasons are `rotated`, `consumed`,
`revoked`, `replay`, `session`, `policy` and `disabled`. Cleanup must retain the entire chain until
more than 24 hours after grant expiry, then remove it as a unit. Ending a session must revoke the
associated grants while preserving the identities and clients of retained history. Application ID
tokens must include the session identifier `sid` so the issuing client can end that session through
headless sign-out.

#### SC-h97a — Sign-out with an application ID token

The client exchanges a code with the `openid` scope and receives an ID token with `sid`. Calling
headless sign-out with just this `id_token_hint` ends the associated session. Userinfo rejects the
access token of that session.

#### SC-7zr7 — Concurrent rotation

Two requests present the same refresh token. At most one successor is created. Reusing the completed
token closes only its grant. A different grant of the same user and client survives. A failure
during signing leaves the predecessor usable even if a concurrent write has already started.
Deleting the session retains the predecessor's original rotation time and reason. An attempt to
reopen it or replace that reason fails. One hour after grant expiry cleanup retains the history. The
next cleanup after 25 hours removes the whole chain.

#### SC-7zr8 — A signed token has no refresh token

A client completes the code flow without `offline_access`. Its access token has a live grant. The
revocation endpoint reports `unsupported_token_type` for the active JWT. Closing its grant by
identifier or replaying its redeemed code ends access. A separate authorization for the same client
stays valid. Closing the session ends every authorization on that device. A later revocation request
with that inactive access token succeeds without changing another authorization.

### BR-7zr5 — Platform privileges require an explicit operator decision

The installation must never promote users by email domain. The trusted CLI must bind the initial
Owner to an explicit verified platform identity and a deployment operator ID. Later grants require
invitation acceptance. Database diagnostics must omit credentials, query text and parameters.

#### SC-7zr9 — Bootstrap once

The CLI contacts IAM at `admin.auth.internal_url` without an operator web server. A deployment
operator bootstraps a verified user. A second attempt cannot assign another Owner. Neither user
gains membership or tenant permissions.

#### SC-7zra — Ineligible applicant

An unverified platform account and an application account with a matching address are ineligible.

#### SC-7zrl — Operator identity comes from the deployment environment

A command without IAM_OPERATOR_ID fails before the bootstrap write.

#### SC-7zrn — Bootstrap diagnostics

An operator attempts an ineligible grant, then encounters an unavailable database, a database access
error or an incomplete schema. Each command fails with a distinct diagnostic. The output contains no
connection strings, credentials or SQL parameters.

### BR-7zr6 — Platform email verification works before organization creation

A local installation with optional verification must allow email and password registration and
sign-in without SMTP. A user must be able to request and confirm the current address later.
Mandatory verification requires a configured system transport before readiness. Delivery failure
must never issue an unverified session. Confirmation and recovery tickets must be single-use, expire
and bind the intended realm, user, purpose, address and credentials version. Both platform and
application realms must store only a digest of the recovery secret. Platform verification requests
and confirmations must each allow at most 20 attempts per IP address per hour across replicas.

#### SC-7zrb — Optional verification

A user registers without an organization or SMTP. Once delivery is configured, a request sends a
confirmation code for that account. The first valid confirmation verifies the current address. A
repeat or a stale code cannot change another address. After 20 requests from one address in an hour,
another request receives 429 with a retry interval. Confirmation remains available until its own
limit is reached. Both operations must use the current platform key version on every request. After
key rotation, a running replica and a newly started replica must share the same counters.

#### SC-7zrc — Mandatory verification

Without a system transport the service refuses readiness. With a configured but unavailable
transport an unverified registration or sign-in produces no session.

#### SC-7zrk — Recovery tickets belong to one identity in one realm

The adapter stores a recovery ticket for a platform or application user. Only that realm can resolve
the ticket. Its signed destination and recovery token must match the same ticket. Opening the link
checks the current recipient, address, expiry and credentials version without consuming the ticket.
Changing the credentials version invalidates it. A replacement ticket works once.

### BR-ar8c — Related application configuration changes share one commit

A DBOS side-effect step must record the attempt in Audit before each contiguous group of
configuration operations in `applicationUpdate`. The group and its command receipt commit in one IAM
transaction. A separate side-effect step records the outcome from that receipt in Audit. A replay
can repeat either idempotent Audit step without reapplying a committed mutation. Each user operation
retains its own outcome. A business refusal rolls back earlier positions in the group and skips
later positions. Infrastructure failures remain failures. Only committed changes can trigger
invalidations and status events. A command receipt must omit one-time client secrets.

#### SC-ar8c — Client provisioning fails after a configuration edit

The configuration edit is rolled back. The failing operation reports its reason and the earlier
operation reports `BATCH_ROLLED_BACK`. Replaying the same command returns the recorded rejection
without a second rejection audit or a configuration invalidation.

### BR-7zr7 — Authentication belongs to the active realm selected by the route

IAM must derive the realm, client, owner, issuer and resource from the registered route, stored
ownership and trusted public origin. A missing or inactive application must fail without selecting
the platform. A change to the client, methods, activity or secret must take effect on every replica.
An in-flight load must never replace a newer policy. Keys must remain verifiable for seven days
after rotation.

#### SC-7zro — The Admin client and an application share an email address

Admin completes a code exchange and refresh with its registered client. The application cannot
exchange either credential. Only the platform identity appears in the Admin grant and the operation
produces no application registration event.

#### SC-7zrr — A second replica misses a policy notification

A policy changes while the first replica loads its dependencies. Both replicas use the current
methods and secret on their next resolution. Concurrent callers retry a discarded load when
invalidation arrives during that load. A request started after the change sees the new policy even
if an earlier request is still reading the previous policy. Once the realm is disabled neither can
start a login.

#### SC-7zru — A signing key reaches the end of its grace period

A key remains usable for verification six days after it expires. Eight days after expiry, validation
rejects that key. Rotating storage encryption preserves signatures during the verification window.
Once both realms have moved to the new root and re-encryption has finished, linked accounts retain
their access and refresh tokens with only the new root available.

### BR-7zr8 — Each realm enforces its method policy

Headless authentication must enforce the selected realm's eligibility, credential checks, identity
limits and verification requirements. New platform passwords must contain 8 to 128 characters and
new application passwords 10 to 128 characters. Sign-in must accept an existing nonempty password up
to 128 characters. Registration, delivery and email verification are independent decisions. Platform
authentication must keep phone-only enrollment and SMS disabled. When a step requires an email
verification destination, the client must supply a `verify_uri` with a registered redirect origin. A
credential operation must keep its own checks until it finishes. A credential operation nested in
the same request must fail instead of replacing them.

#### SC-7zrp — A registered application user signs in with a verified phone

An existing user confirms the phone code and later signs in by email code. Both sessions belong to
the same identity and profile. A phone-only identity exposes no synthetic email in OAuth claims.

#### SC-7zrq — A password reset commits during sign-in

After a successful reset, an old password check cannot create a session. The reset ticket cannot be
reused and the new password works. A reset started inside the same sign-in request fails and leaves
the sign-in checks in place.

#### SC-7zrs — A password requires verification

The platform configuration advertises the creation bounds. Sign-in accepts a shorter existing
credential and returns a verification step for an unverified user without granting a session or
code. A verified application user can still sign in with a password while the email provider is
offline. An unverified user receives no authorization code during the outage. IAM does not treat a
provider outage as a wrong password. When only social sign-in is enabled, a user with an unverified
provider address receives a verification link before the first session. Without a working sender,
registration through that provider is unavailable.

### BR-7zr9 — Security state is isolated by realm and purpose

Authentication transactions, cookies, limits, encrypted fields and signatures must be bound to the
realm. A signature must authorize only its intended action. Platform audit records must omit
application and organization identifiers. Application audit records must use the resolved owner. The
adapter must hold the policy lock until the corresponding write commits. An encrypted phone proof
update must lock and update the exact row used for authenticated encryption.

#### SC-f2zz — Retire the original authenticator encryption key

An enrolled platform user has an encrypted secret and backup codes. Readiness accounts for both key
versions. After rotation and retirement of the original key, the user can still sign in with the
same authenticator and use an unused backup code.

#### SC-7zrt — Replacing a realm leaves its security state behind

Two realms owned successively by the same application have independent cookies, identity limits,
actor pseudonyms and encrypted records. Reset and verification signatures are distinct in each
realm.

#### SC-7zsd — An operator retires a root key with outstanding deliveries

Rotation re-encrypts live phone proofs and delivery envelopes with the original realm and row
binding, removes expired content, and counts unfinished rows including those locked by other
transactions. The stored key version equals the envelope version. After switching realm keys and
finishing all batches, readiness succeeds with only the new key.

#### SC-rs7e — An operator replaces a root key with the CLI

Two root key versions are deployed and the target version is active. The operator runs
`zaytra iam rotate-keys`. While application realms still use the old version, the command changes
nothing and reports how many there are, because their rotation ends the sessions of their users.
After explicit consent it rotates every realm and stored secret and reports the versions still in
use. A repeated run continues after an interruption. The command refuses to start when the active
version differs from the target or a version is missing. It runs in the runtime image, which has no
sources. An unusable key map and a record that cannot be decrypted give different errors, and
neither contains key material.

#### SC-s7re — A rejection before realm resolution

A route references an unavailable application. The refusal records only the entry surface and
reason. No tenant identity is inferred from the submitted path.

### BR-7zsa — Delivery is durable and scoped to the live proof

IAM must store expiring encrypted delivery content together with the proof in one transaction and
recover committed, undispatched deliveries. A delivery must use only the selected realm's transport,
original recipient, purpose, expiry and idempotency key. A reference alone must not authorize
reading the content. IAM must check caller, delivery binding and current authorization before
dispatch. Retries must be bounded by attempt count and expiry. Completion, cancellation and expiry
must remove the content. Neither workflow data nor telemetry, errors or receipts may contain
passwords, codes, ticket URLs, cookies or tokens.

#### SC-7zsa — Dispatch resumes after process loss

A worker stops after commit and before dispatch. Another worker delivers the same proof with its
original expiry. A lost SMTP acknowledgement can cause another email with the same proof. A
superseded proof cannot be sent on the next attempt. An OTP or recovery request through HTTP or the
server API encounters a delivery queue error. Even when the provider suppresses the error, no new
proof or delivery survives rollback. A successful request enqueues exactly one delivery.

#### SC-7zsb — The platform has no organization

System SMTP delivers verification, sign-in and recovery messages using the platform sender, locale
and public issuer without any project or installation. An unauthorized destination or insecure
transport is rejected. Only an explicit local Mailpit configuration permits plaintext loopback SMTP.
If delivery is disabled, IAM omits dependent methods and rejects their direct steps. The sender name
alone does not enable delivery. An unsupported or invalid locale uses English. The SMTP client
checks every DNS answer before connecting, preserves the configured TLS name and can switch
addresses after a connection failure before submission. A permanent refusal ends the delivery
immediately.

#### SC-7zsc — A provider returns message content

A provider reflects a login code or verification link in a receipt or error. Neither a successful
send nor a retry leaves that value in durable inputs, snapshots, outputs, errors or audit events. A
reset or resend request has the same public outcome for a known and an unknown address.

### BR-tm14 — Authentication updates preserve independent deadlines

In both realms, an update to session metadata must leave the current expiry unchanged even if the
caller echoes a previously read timestamp. Bulk updates and transactional operations must follow the
same rule. An explicit renewal must store the requested library-owned time with the precision
supplied by the library. Deadline and revocation checks must distinguish instants one microsecond
apart.

#### SC-tm14 — A concurrent renewal survives a metadata update

A provider reads a session ending in `.123456Z`. Another transaction advances the expiry to
`.123457Z`. Updating metadata through the provider with the old value leaves `.123457Z` stored. A
separate renewal with the millisecond value `.123Z` stores `.123000Z`. Both platform and application
sessions follow these rules.
