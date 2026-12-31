---
title: Live OAuth authorization and Admin request budgets
status: proposed
related:
  - specs/canonical/services/iam/contract-live-authorization
  - specs/docs/adrs/iam-authentication-storage
---

# Live OAuth authorization and Admin request budgets

## Decision

IAM selects the realm, issuer, audience and allowed client before processing the bearer. For Admin
these are the platform realm, its configured public issuer, the Admin resource and the system
client. The application service supplies the owning application and its expected resource. IAM
verifies the [access JWT](https://www.rfc-editor.org/rfc/rfc9068.html#section-4) and reads the
current grant, session, user, client, resource, realm and required consent from PostgreSQL. A
positive or negative decision never survives a request. Unavailable verification returns 503. The
gateway preserves that distinction and signs a new request context only after IAM succeeds.
Membership and permissions stay in IAM. Signing covers the grant identifier, scopes and earliest
expiration so a command can recheck its source under lock. A subgraph cannot use a bearer directly.

IAM resolves every presented credential against current state. The gateway checks the RBAC catalog
fingerprint before signing the returned context.

IAM locks the owner before selecting sessions, then sessions and grants in ID order. A session
insert shares the owner lock. Authority reductions close affected grants permanently. The session
deletion trigger closes grants before foreign keys can clear the session reference. Bulk account
operations also close any detached tokens. The authenticated client can revoke a refresh token or
its rotated predecessor. A valid access JWT receives the
[unsupported token type error](https://www.rfc-editor.org/rfc/rfc7009.html#section-2.2.1). A trusted
IAM command can revoke a grant directly, even without a refresh token.

Only an atomic, conditional update of one live predecessor permits issuance. The successor,
signature must succeed together. An issuance failure rolls back the transaction. A proven replay
commits closure of the matching grant and returns `invalid_grant`. Already running requests may
finish. IAM never repeats a business operation automatically.

## Exchange and replay

`grantExchange.ts` opens a read-committed transaction after client authentication. It locks the
realm and client for share and checks the client's revision and secret overlap before looking up a
code or refresh. An expired previous secret yields `invalid_client` regardless of token existence. A
repeated scope parameter is an invalid request. An empty or repeated scope name is an invalid scope.
The first code exchange takes a transaction advisory lock. A separate statement compares realm,
client and the stored code key. A collision can delay another request but cannot select its grant.
Refresh preflight locks the owner and session in order with `FOR SHARE`. Separate grants can rotate
concurrently. Revocation and credential changes still take exclusive locks. After locking policy and
consent, rotation uses `FOR UPDATE OF oauth_grant` and rereads the presented refresh under an
exclusive lock. The session joined for its expiry keeps its shared lock. A spent row with `rotated`
or `consumed` identifies replay until the grant ends. Its own expiry only limits first use. A closed
or expired grant causes no further write. An ordinary provider rejection rolls back even if provider
cleanup has already started.

IAM reserves a grant ID before the provider runs. The provider verifies the code and PKCE or
validates a private copy of the locked refresh. Its access claims extension records the actual
client, user, session, resource and effective scopes. The extension has no database side effects.
Only after a successful response does IAM create the code grant or bind the existing grant to the
narrowed scopes.

The realm configures a single routing adapter through Better Auth's `database` option. The token
hook binds the request to its transaction and initializes a private memory adapter for the two token
models. No hook replaces the adapter or relies on nested context merging. Each private store starts
with at most the presented refresh. It holds no shared state, owns no locks and makes no live access
decisions. Other models use the scoped PostgreSQL adapter, including code consumption and local
signing keys. When the handler settles, IAM rejects further operations from its async context and
waits for outstanding adapter calls before releasing the transaction. An error discards the private
results and rolls back PostgreSQL. An `OAuthInvariantError` denotes an internal contract failure.
IAM returns a service error without exposing token details. After commit, local and transport
notification errors are reported separately without changing the revocation result. Administrative
operations still require acknowledgement.

IAM compares each reported refresh with the actual candidate, including its hash, original code,
session, client, owner, resource and exact scopes. IAM consumes the predecessor with one conditional
UPDATE guarded by the database clock. It inserts at most one successor, caps its expiry and reads
the persisted lineage back. Provider operations on the private copy never determine whether a
predecessor was spent in PostgreSQL.

A result with offline access requires a successor. When a client drops offline access, IAM accepts
either immediate termination or a narrowed successor. That successor can be exchanged only once and
cannot issue another refresh. A code without offline access cannot issue a refresh. This narrowing
differs from the original-scope replacement described in
[RFC 6749 section 6](https://www.rfc-editor.org/rfc/rfc6749#section-6). Spent rows remain available
for replay detection and explicit revocation even after the chain ends.

## Provider integration

The pinned version is 1.7.30. The following boundaries are covered by regression scenarios in
`services/iam/src/__tests__`. Run the direct provider fixture and IAM HTTP suites on both versions
when proposing an upgrade.

- `oauth-claims.test.ts` exercises both orders of the provider outputs, conflicting claims, and both
  forms of the last exchange. `grant-revocation.integration.test.ts` exercises locking, rollback,
  exact deadlines, replay and consent across replicas.
- The provider can include UserInfo as an extra audience for OpenID. IAM verifies the original JWTs,
  checks the access hash and accepts only the configured resource with optional UserInfo. PostgreSQL
  computes both the precise storage deadline and whole epoch seconds for JWT expiry. When the
  original audience and expiry already match, IAM returns the verified bytes unchanged. Otherwise
  the server-only signer uses public `signJWT`, local plugin options and the original key IDs to
  sign the single-resource JWT and rebind the ID token's `at_hash`. IAM verifies both new signatures
  and compares the complete payloads. Its verifier reads each public key once per response. Signing
  key selection remains the provider's responsibility. A single PostgreSQL instant after signing
  sets both remaining lifetimes. No response leaves IAM before the dependency journal commits.
- `oauth-provider-boundary.integration.test.ts` covers the current and previous client secrets,
  strict overlap expiry, immediate revocation and storage failures. IAM owns introspection and
  revocation so that both observe the same live policy as token validation.
- `realm-provider.integration.test.ts` and `application-headless-controller.test.ts` cover
  server-only session handling, credential version checks and atomic proof delivery.

### Provider upgrade checklist

| Assumption to verify on each upgrade                                                                                                                          | Regression evidence                                                                                                                           | Removal condition                                                                                                                |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------- |
| The provider consumes authorization codes through the configured persistent adapter in the IAM transaction.                                                   | Code rollback and concurrent redemption in `grant-revocation.integration.test.ts`.                                                            | A public provider operation returns a verified code binding and delegates consumption to IAM.                                    |
| Provider token reads and writes go through the configured database adapter, including transaction callbacks. The two token models stay isolated per exchange. | Parallel requests, both output orders and closed contexts in `oauth-claims.test.ts`, plus blocked key reads and replay across pools.          | A public issuance API returns token candidates without writing either model and awaits all work before returning.                |
| JWKS persistence uses the realm adapter and public signing API. OpenID can add the UserInfo audience.                                                         | Key rotation in `realm-provider.integration.test.ts`, unchanged JWT reuse, expiry caps and rollback after signing failure in the grant suite. | The provider accepts the exact single audience and absolute grant deadline before signing and binds the ID token to those bytes. |

### Refresh timing

With an isolated PostgreSQL 18 maintenance URL in `IAM_REALM_TEST_DATABASE_URL`, set
`IAM_MEASURE_REFRESH=1` and select the case named `measures refresh latency` in
`grant-revocation.integration.test.ts`. It reports p50, p95 and p99 in milliseconds for the loopback
HTTP exchange and the final signer separately, with and without OpenID. Each series excludes 20
warm-ups and measures 100 sequential rotations. Only the test rate limiter clock advances between
requests. The signer measurement includes its endpoint and key access. HTTP time includes receipt,
verification and commit. The difference between scope sets also includes ID token issuance. Compare
the same series across revisions. The gateway and browser budgets below require separate
measurements of those complete paths.

## Proposed release budgets

Measure the complete gateway authorization step, including the HTTP call to IAM and context signing.
Report p50, p95 and p99 separately for each selection. Count SQL statements issued by the IAM
request, including dependency reads. Report background work separately. The budgets below are
proposals for the controlled load, pending review by the service owners.

| Selection                                          |   p95 |    p99 | SQL statements per request, p95 |
| -------------------------------------------------- | ----: | -----: | ------------------------------: |
| Signed in without an organization                  | 30 ms |  60 ms |                               8 |
| Project member with organization and project roles | 60 ms | 120 ms |                              24 |
| Project owner                                      | 45 ms |  90 ms |                              14 |

For both HTTP authorization and refresh, the permitted number of successes on a closed grant for
checks started after commit is **zero**. There is no propagation interval. Transport timeouts do not
define a latency objective.

For a protected screen after reload, propose p95 of 1,000 ms and p99 of 1,800 ms on the reference
host. Compare cold navigation, warm restoration and an already active page with two Admin replicas.
Measure from navigation start to the first protected screen being ready. Report HTML and script
loading, Next.js refresh, IAM SQL and signing, GraphQL `current` through the gateway and context
selection separately. A backend timing cannot establish browser readiness. The production browser
measurement requires the OAuth client and recovery flow in Admin. Keep this release gate open until
the integrated flow is measured.

## Reference experiment

Record the exact Git revisions of both implementations. Use isolated PostgreSQL
databases, the same synthetic population, round-robin replicas and the same offered load. Exclude
fixture setup and warm-up. Report pool occupancy, waiters and PostgreSQL activity with latency.

## Operator requests

IAM binds the Ops audience to a separate client and signs a short-lived proof for the destination
service and GraphQL request. Every receiver asks IAM to verify the original grant and session,
current role epoch, capabilities and optional organization or project. An unavailable authority
blocks execution. IAM repeats authorization under the operator lock before the first write. Recovery
can publish a committed result after revocation. A new effect requires fresh admission.
