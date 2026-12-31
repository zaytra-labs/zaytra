---
title: Authentication storage and platform initialization
status: accepted
related:
  - specs/canonical/services/iam/contract-auth-realms
  - specs/canonical/services/iam/contract-platform-credentials
  - specs/canonical/services/iam/workflow-member-invite
---

# Authentication storage and platform initialization

## Boundary and installation

A realm owns authentication records. One platform realm exists independently of organizations. An
application owns a separate realm even when another service provisions it. The organization owns the
application. IAM continues to expose `User` and `ApplicationUser` Global IDs based on the text
identity ID and sends application events with `applicationId`, `organizationId` and
`applicationUserId`. A platform registration never produces an application event.

Use PostgreSQL 18 or later. Run `zaytra db migrate` before starting IAM. Migrations 0800 and 0900
follow the project migrations and leave the 0700 series available to the RBAC work. Both lock the
affected tables and check for unexpected records before replacing storage. A populated installation
requires investigation. This order has no data conversion path. Never empty a database to force the
check to succeed.

Migration 0900 persists the client's end-session capability, independently of public route exposure.
An authorization attempt remembers its realm key version and whether the client requested explicit
consent. The two refresh uniqueness rules have different purposes. Only one row per grant can be
unspent, while a spent row can have only one successor over its entire lifetime. Completion time and
reason cannot change, including during session detachment. Cleanup uses the grant deadline plus 24
hours for the whole chain.

Migration 0901 indexes the nullable session reference on grants and the session and grant references
on both token tables. The leading column supports the single-ID lookup during foreign key cleanup or
provider replay. The token indexes also include the realm for scoped revocations.

Migration 0904 gives each retained session reference one composite foreign key. Its
`ON DELETE SET NULL (session_id)` action preserves realm and user ownership. With separate keys,
PostgreSQL could check ownership before the other key cleared the reference, causing logout to fail
depending on constraint trigger order.

Migration 0905 requires an empty verification table and does no conversion. It keys OTP uniqueness
by realm, purpose and address, and password recovery by realm and owner. Credential invalidation,
key rotation, expiry and delivery use the explicit purpose. A first-time OTP recipient may have no
owner. In that case the proof acquires its owner and credential version upon successful
registration. The OTP advisory lock, replacement delete and unique index use the same realm, purpose
and address. A new provider identifier cannot leave an older code active. Restoring a failed attempt
never deletes a newer proof. Missing OTP recipients and unsupported delivery types return HTTP 400.

An HTTP or server-side request to issue an email code, phone code or password reset enters
`authProofs.issue` once. The endpoint guard requires the realm's transaction. The delivery callback
records a failed enqueue even if the provider catches the exception. The proof, original return
binding and queued delivery commit together. The worker dispatches only committed deliveries.

## Startup and secrets

`zaytra create` creates two local files with mode `0600`. Keep both out of version control and
container build contexts. A repeat invocation on the same project stops without replacing either.
Configure deployments through the operator's secret store.

| Setting                                                                        | Consumers     | Meaning                                                                                                                                                                                              |
| ------------------------------------------------------------------------------ | ------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ADMIN_AUTH_CLIENT_SECRET`                                                     | IAM and Admin | Same random 32-byte value encoded as base64url. IAM stores the provider-compatible SHA-256 digest.                                                                                                   |
| `ADMIN_AUTH_CALLBACK_URLS`                                                     | IAM           | JSON array of explicit Admin callback URLs such as `["http://localhost:8080/api/auth/callback"]`. Use HTTPS outside local development.                                                               |
| `ADMIN_AUTH_ACTIVE_COOKIE_KID` and `ADMIN_AUTH_COOKIE_KEYS`                    | Admin only    | Active key identifier and JSON map of independent base64-encoded 32-byte keys. Local values live in `.env.admin`.                                                                                    |
| `IAM_APPLICATION_AUTH_ROOT_KEYS` and `IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION` | IAM           | The platform pins its initial version. The platform and each application derive distinct secrets using separate HKDF contexts.                                                                       |
| `IAM_REQUIRE_EMAIL_VERIFICATION`                                               | IAM           | Defaults to `false`. Mandatory verification requires the system transport at startup.                                                                                                                |
| `IAM_OPERATOR_ID`                                                              | Operator CLI  | The trusted launcher sets the authenticated operator's ID for initial Owner bootstrap.                                                                                                               |
| `IAM_PLATFORM_SMTP_URL` and `IAM_PLATFORM_EMAIL_FROM`                          | IAM           | System SMTP endpoint and sender, independent of organizations. Use SMTPS or SMTP with required STARTTLS. Only a local Mailpit fixture may use `IAM_LOCAL_MAILPIT=true` over loopback in development. |

The initial transaction serializes replicas, creates the policy, origins, `urn:zaytra:admin`, the
`zaytra-admin` confidential client and the resource binding. Later starts compare persisted settings
and fail readiness on a mismatch. A restart never rotates credentials. Keep client rotation separate
from cookie rotation. For cookie rotation, distribute the additional key to both Admin replicas
before switching the active identifier. Retain the previous key through the cookie lifetime. Client
rotation requires an explicit coordinated change to the IAM hash and the client secret across
replicas. Verify both replicas before retiring old material.

## Realm resolution and signing

A registered route selects the platform or supplies the application ID. The resolver reads ownership
and the current policy before serving a cached runtime. Each resolution checks the sender and
configured delivery channels used by that application. Only matching snapshots and channel
availability share a build. The resolver rechecks both before publishing it. Invalidation discards
pending builds and cached entries. Callers retry with a fresh snapshot up to twice. Persistent
changes return HTTP 503 on application routes. A missed notification is covered by the next read.
The trusted IAM origin and the registered base path determine the issuer. The resource must match
the canonical value for the owner.

The provider uses the selected realm secret and retains earlier versions for decryption. IAM derives
separate keys for the action, realm kind, internal ID and version. Signing keys rotate after 30
days. The public key remains available for seven more days. The OAuth verifier selects a public key
by realm and key ID on each request. Live grant checks apply even when general caching is enabled.

Distribute both root versions before activating the new version. Rotate the pinned platform version
explicitly with `rotatePlatformSecret`. It preserves sessions and signing keys. Application rotation
with `rotateRealmSecret` clears authorization contexts, verification records and sessions. Drain
writes using the old version and repeat `reencryptStoredSecrets` until no work remains. It updates
provider credentials, both signing-key envelopes and Better Auth access and refresh token envelopes
on linked accounts. The same batch budget covers encrypted phone proofs and delivery envelopes. Skip
locked rows and count them as remaining. Expired entries can be removed. Re-encrypt live content
with its original realm and row binding. Better Auth 1.7.30 stores the provider ID token outside
this envelope format. Check `listUsedKeyVersions` across all realms and retain every version still
needed by stored records or unexpired transitions.

Operators run these steps with `zaytra iam rotate-keys --from <version> --to <version>`. The command
rotates the platform realm first. It changes application realms only with
`--end-application-sessions`, because their rotation ends sessions. The procedure and the other key
families are in `deploy/framework/KEY_ROTATION.md`.

## Better Auth storage contract

These paths describe the Better Auth 1.7.30 adapter and the OAuth, email OTP, phone and JWT plugins.
The selected realm is a mandatory predicate around every group of user filters. Application reads
additionally require an enabled realm and an active application and organization. The SQL views join
on both realm and identity. The adapter rejects native joins. Better Auth performs its related reads
through the same scoped adapter.

| Logical operation                                 | Select, filter and ordering                                                                                                                                          | Effect                                                                                                                                                                                                      |
| ------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `user.findOne` and `findMany`                     | ID, email, phone, profile fields and selected output fields on the active joined identity. ID lists use `in`. The provider can request case-insensitive comparisons. | SQL evaluates filters, sort direction, offset and limit before returning the selected records.                                                                                                              |
| `account` and user with accounts                  | Provider and external account ID, or `userId` and provider. The related user lookup uses its text ID.                                                                | Credential and linked account reads share the identity realm. Password writes advance the credentials version.                                                                                              |
| `session` and user with sessions                  | Session token, ID, `userId`, expiry and token lists. Session and account reads resolve the related user by ID.                                                       | An insert checks an active realm, identity and profile. Closing a session closes its grants before clearing retained history's nullable session ID.                                                         |
| `user.create`                                     | Generated text ID, normalized address, verification state, phone, name components and provider image.                                                                | Identity and profile share the caller's IAM transaction or a new one. Registration never depends on a post-commit hook to create a profile.                                                                 |
| `user.update`, `updateMany`, `count` and deletion | The same joined filters, including name and status. Updates lock matches in ID order and change only supplied fields.                                                | The identity owns login data. The profile owns names and image references. Count and deletion stay in the selected realm. Membership restricts deletion.                                                    |
| `verification`                                    | Identifier, latest `createdAt` first, expiry and single-row consumption.                                                                                             | A recovery identifier is hashed. Owner, address and credentials version bind the reset. A new ticket supersedes the prior ticket for that user.                                                             |
| `jwks`                                            | Key ID and creation time, restricted to the realm.                                                                                                                   | Both providers encrypt signing keys. IAM also binds each encrypted key to its realm, row and version.                                                                                                       |
| OAuth client, consent and code                    | Client ID, owner, scopes, resource and hashed code identifier.                                                                                                       | The token exchange writes one grant per realm, client and code. A signed JWT carries the grant ID even without `offline_access`.                                                                            |
| Refresh, rotation and revocation                  | Token hash, grant, client, owner, session and predecessor.                                                                                                           | One transaction locks the owner, session and grant, claims one predecessor and records at most one successor. Reuse closes that grant. Expiry cleanup removes the entire chain 24 hours after grant expiry. |
| Authorization context and headless tickets        | Realm, client, channel, purpose, signed transaction or owning session, expiry and consumption state.                                                                 | A conditional update consumes a ticket once. The hourly cleanup removes old contexts and retained tickets.                                                                                                  |

The adapter supports equality, inequality, set membership and exclusion, ordered comparisons, and
literal prefix, suffix and substring filters. Unknown fields and operators, ownership changes and
numeric increments on a user fail explicitly. A supplied first or last name takes precedence over a
provider display name. Otherwise the first word becomes the first name and the rest the last name.
The display name is the space-separated non-empty components, initially empty for Admin. Social
images remain separate from the Media file ID used by `User.avatar`.

The provider's public `verification.storeIdentifier` hashes each opaque identifier with its realm.
The before hook translates the public credential operation into request state. IAM binds the
recipient and credentials version under lock and records the inserted proof ID. The delivery
callback must match that exact row, purpose and address. Recovery additionally stores the digest of
the delivered token for callback lookup and binds the continuation separately. The adapter checks
the active owner, current address, credentials version, consumption state and expiry on recovery
lookup and consumption. OTP restoration preserves the consumed proof's binding. Session creation
checks the consumed proof or the password credential read before password verification.

The joined views select candidate IDs. Writes lock the corresponding `auth_user` rows in ID order,
then the matching profile rows in ID order. The adapter checks the original filters again under
those locks. This keeps the shared `auth_realm` row available for other users' session inserts.
Platform credential changes use the same realm ID for the profile, session, credential account and
identity. Email checks compare the normalized address directly against the `(realm_id, email)` key.

Operator changes, platform email changes and blocking lock the operator state before identities and
profiles. Delegation locks identities and then platform profiles in ID order. An invitation locks
the actor and recipient together, rechecks the recipient and validates all roles before inserting
the membership or any assignment. Blocking revokes sessions without deleting membership. Transfer
ownership or delete the organization before removing an owner's membership.

## Initial instance Owner

An ordinary signed-in platform user can create an organization and project locally without SMTP. A
domain or organization role never confers operator access. After configuring system mail, send JSON
to the IAM origin using the following operations.

| Request                             | Body and authorization           | Result                                                                                                                                                      |
| ----------------------------------- | -------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `POST /auth/platform/email/request` | `{"email":"owner@example.test"}` | Generic `202` for a configured transport. A one-time code goes to the eligible current address. Without a transport the response is `503`.                  |
| `POST /auth/platform/email/confirm` | `{"code":"<one-time-code>"}`     | Confirms the address once within 15 minutes. A pending replacement requires the original session's Bearer token. An expired or stale request returns `400`. |

A verified operator keeps the current address until confirming the new one. Set `IAM_OPERATOR_ID`
from the trusted launcher and run `zaytra iam bootstrap-owner --user-id <platform-id>` once. The
bootstrap records the deployment actor and selected verified account. Further assignments require a
single-use invitation. The issuer must remain an active Owner at the same role epoch. The recipient
enters the invitation code in their Admin profile. Assignment, revocation and blocking serialize
with platform email changes. The last active verified Owner cannot be lost.

Every invitation also has a purpose and an access period of one hour to one year, which starts at
acceptance. Only the Owner role may be permanent, and at least one permanent Owner must remain. IAM
limits an Ops session by the end of its assignment, so access stops without an operator action.
Ops mutations and payload disclosure need a sign-in of the last ten minutes. IAM checks this before
it signs the request context, so the owning service never receives a refused operation. Emergency
access uses the same invitation with a short period.

### Operator API

IAM supports the separate `zaytra-ops` client with resource `urn:zaytra:ops` and issuer ending
in `/auth/ops`. Deployments using this client supply `OPS_AUTH_CALLBACK_URLS`,
`OPS_AUTH_CLIENT_SECRET` and an independent `OPS_GATEWAY_TOKEN` to IAM. Keep `/internal/` private.
The Admin web server serves the operator console on the Ops hostname declared in `admin.ops`; it
receives the same client secret and gateway token, and its own `OPS_AUTH_COOKIE_KEYS` and
`OPS_AUTH_ACTIVE_COOKIE_KID`.

System mail requires the deployment SMTP transport. Bootstrap both bindings on an empty database.
Recreate local databases before switching revisions.

## Verification

Run the IAM suite with `IAM_REALM_TEST_DATABASE_URL` and `IAM_CREDENTIAL_TEST_DATABASE_URL` pointing
to a disposable PostgreSQL 18 maintenance database with database creation permission. The suites
create and remove random private databases and use synthetic accounts and delivery fixtures. Run
`yarn --cwd services/iam test --runInBand`, `yarn --cwd packages/cli test` and
`yarn --cwd packages/zaytra test`. The e2e OAuth, project and context suites exercise the running
service and gateway in both topologies.

## Dispatch committed proofs

The delivery row and the expiring proof commit together. The encrypted content is bound to the
realm, operation and recipient. A scheduler leases committed rows and starts a bounded DBOS attempt
with the reference and attempt number. A lost dispatch reply leaves the full lease available for the
worker to finish. An expired lease permits recovery after process loss. Replaying a send preserves
the proof and idempotency key. The attempt records a classified outcome. Success, expiry and
cancellation release content. Old root keys must remain available while live rows use them.

Platform mail uses the operator's `IAM_PLATFORM_SMTP_URL`, `IAM_PLATFORM_EMAIL_FROM` and optional
`IAM_PLATFORM_EMAIL_NAME`. Production requires TLS and a public DNS destination. For a development
Mailpit on loopback only, set `IAM_LOCAL_MAILPIT=true` explicitly. Mandatory verification checks the
transport at startup. Optional local sign-in works without a configured transport.

For application delivery the reference travels through Notifications as template data. The workflow
binds it to one delivery. Apps requests a sealed value for the selected installation and uses a
per-invocation private key to open it at the provider boundary. The original code or link therefore
stays out of workflow inputs, rendered snapshots and broker results. The installation receives it
only when sending to the intended recipient. Provider receipts and diagnostics are reduced to a
classified result before returning from the handler. Completion matches only the bound delivery ID.
An unknown provider result releases the encrypted payload and leaves the proof valid. A retry is
safe after a confirmed temporary rejection or a transport failure before execution.

## Platform client resources

The platform configuration stores a null resource. The system client determines the permitted
resource and session mode. The database binds the client and audience in each grant and keeps a
fixed resource per application realm. The Ops session stores its assignment epoch. Rotation,
revocation and validation check that original binding. An Ops session lasts at most two hours.
