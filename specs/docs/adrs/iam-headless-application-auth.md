---
title: Headless authentication of application users through a server-side web client
status: accepted
related:
  - specs/canonical/services/iam/contract-application-headless-auth
  - specs/canonical/services/iam/contract-application-phone-otp-auth
---

# Headless authentication of application users through a server-side web client

## Shared method decisions

Admin and customer applications own their forms, browser sessions, CSRF protection and navigation.
Each server-side client authenticates to IAM. IAM normalizes input, applies the selected realm's
limits, calls the provider and classifies outcomes. Sign-in validates a supplied credential
independently of the minimum for a new password. Linking requires a fresh session and verified
email. An unlink must leave another usable sign-in method.

## Context

The customer application owns every sign-in and account page. The direct Better Auth JSON routes
(`/sign-in/email`, `/sign-in/email-otp`, `/sign-in/social` and so on) create a Better Auth session
in the browser, bypass the OAuth authorization code flow, do not bind steps to the authorization
parameters and rely on the browser IP, which the server-side client does not see.

The approach follows the IETF draft
[OAuth 2.0 for First-Party Applications](https://datatracker.ietf.org/doc/draft-ietf-oauth-first-party-apps/)
(authorization challenge endpoint): the first-party client collects credentials in its own UI, and
the authorization server responds with an authorization code that is exchanged for tokens in the
usual way.

## Decision

- Application users sign in exclusively through /headless/v1 on the application auth host. Service
  bootstrap or applicationUpdate.authentication.redirectUris provisions one confidential web client
  per realm. Admins can update callbacks, disable the client and rotate its secret. Consent is
  always skipped. Application realms expose no browser login, consent, session or discovery
  endpoints. The server supplies credentials and a PKCE challenge. Browser requests carrying Origin
  are rejected on server-only endpoints. Provider callbacks and signed browser links remain
  available.
- Token exchange, introspection and revocation require HTTP Basic client authentication. The
  optional form `client_id` cannot replace it. Rotating the secret of a customer application's web
  client keeps the previous secret valid for 24 hours (`previous_client_secret`), so that the
  customer application's server can switch over without signing out application users. If a leak is
  suspected, rotation with `revokePrevious` revokes the previous secret immediately.
  Administrator-managed clients have no overlap. IAM and the provider share
  `OAuthClientSecretCodec.match`. The client projection contains only the current digest. During
  token exchange, `storeClientSecret.verify` resolves the authenticated realm, client ID and
  revision on the transaction connection. The stored digest must still be current. The selected
  secret must match the initial decision at the database's current time. No client credential
  snapshot enters a provider cache.
- A transaction stores the authorization parameters and rotates an opaque identifier at each step.
  It ends after five failed attempts. Each rotation extends the lifetime by ten minutes, up to
  thirty minutes from creation.
- IAM calls the provider's authorize endpoint without a browser session for login. It accepts a
  signed query only from the expected step and verifies its original bytes with the current realm
  secret. The public authorization parameters are restricted before signing. A server-only endpoint
  submits the complete query to the provider middleware and reads `getOAuthProviderState()`. IAM
  validates issuance time and expiry. The provider redirect stays inside IAM. No browser
  authorization endpoint or consent page is published. A key change requires a fresh attempt. The
  Admin server requires a decision for offline access before starting a transaction. Recovery uses
  only `openid email`.
- Account operations require a live user grant and apply the operation's freshness policy.
- Steps call internal Better Auth endpoints with the signed `oauth_query`. The `oauth-provider`
  after-hook issues an authorization code, which the controller verifies (a single `code`, `state`,
  `iss`, a registered `redirect_uri`) and returns as `completed`. Tokens are issued only through the
  standard `/oauth2/token` with PKCE. A server error or Better Auth's own limit is returned as
  `temporarily_unavailable` / `slow_down` and is not counted as a failed attempt. If the transaction
  expired after the code was issued, the code is discarded and the created session is ended
  immediately.
- The end user's IP and user agent are passed in the `zaytra-end-user-ip` and
  `zaytra-end-user-agent` headers. Limits: per client, per end-user IP, on client authentication
  errors by the real IP, and per identity without IP (HMAC of the normalized email or phone): failed
  password sign-ins — 20 per hour per email, registration — 20 per hour per email, code requests —
  10 per hour per email or phone. For password sign-ins only failures are counted, so that knowing
  someone else's email does not allow locking the owner out; for this, the limit port got an
  optional check without consumption (`peek`). Code entry is additionally limited to three attempts
  per code in Better Auth and five failed steps per transaction.
- Shared counters are stored by `RedisApplicationAuthRateLimitAdapter` (an Upstash-compatible Redis
  REST API). The connection uses `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN`. Outside
  the sandbox environment (`development`) the service does not start without them, and an
  unavailable store prevents the runtime from becoming ready (BR-r9l1). Lua atomically checks and
  increments the counter with a TTL from the first allowed request. `peek` does not create keys,
  does not consume the limit and does not extend the TTL. Rejections do not increment the counter
  and do not extend the TTL. This keeps the full interval between code sends, including calendar
  minute boundaries. Only sandbox uses process memory. The failure policies of individual limits are
  kept; mandatory checks return a temporary error when the store fails.
- The token endpoint accepts a forwarded end-user IP only from the authenticated web client. Both
  per-user and shared client limits apply when the header is supplied.
- Social sign-in: the `social/start` step issues a one-time transition ticket for 60 seconds. The
  browser opens `social/launch`, which consumes the ticket and the transaction, creates an error
  ticket and redirects to the provider. A provider error returns the browser to `redirect_uri` with
  `error`, `state` and `iss`. The `social/start` response does not carry a new transaction
  identifier: an abandoned social sign-in requires a new transaction. If Better Auth cannot read the
  state on the callback, IAM records the provider failure before handling the response. A missing or
  mismatched state cookie during sign-in returns JSON without a redirect. A separate account linking
  ticket can recover the return path for an expired link operation. The `social/launch` and
  `social/error` transitions are limited by the browser IP.
- Sign-out revokes the session by the refresh token or `id_token_hint` of the same client and always
  responds with `200 logged_out`. OAuth Provider needs its internal `enableEndSession` flag to emit
  `sid` in ID tokens. The realm adapter supplies this constant. Admin and service bootstrap have no
  browser logout settings, and there is no public end-session endpoint.
- Better Auth credential, session and email token handlers run in-process. Only signed headless
  links are sent by email. IAM validates reset tokens before returning to the application.
- The application renders the password reset page. The `password/forgot` step accepts a `reset_uri`
  of the same origin as the transaction's `redirect_uri`. Better Auth checks `redirectTo` against
  trusted origins, so the email contains the IAM `password/reset-link` transition with a signed link
  (`ref`, an HMAC from a separate purpose secret, valid for the lifetime of the reset token). The
  transition appends the token or `error=invalid_token` to `reset_uri`. The new password is set by
  `POST /headless/v1/password/reset` outside the transaction: the link is often opened in a
  different browser, and a transaction lives no longer than 30 minutes. On reset, Better Auth ends
  all of the user's sessions (`revokeSessionsOnPasswordReset`), and the customer application's
  tokens can no longer be refreshed.
- When email verification is enabled, password steps, verification resend and `social/start` with
  sign-up enabled require `verify_uri` on the transaction callback origin. The one-time social
  launch ticket carries that validated page. IAM supplies a signed `callbackURL` for email delivery
  while the signed OAuth query independently binds the code to `redirect_uri`. The
  `email-verification/link` handler verifies the token and redirects to the client page. When
  verification is disabled, password steps without a verification page omit `callbackURL`. A
  registered OAuth redirect does not need to be listed as a trusted browser origin for these
  server-side steps. Resends use limits separate from password resets.
- Better Auth sends a reset or verification email only to an existing user, so a send failure (other
  than `429`) reveals that the email exists. In this case the step responds the same way as on
  success (`reset_link_sent` or `verification_sent`), and the failure is recorded in the audit as
  `delivery_unavailable`.
- The reset token lifetime (`resetPasswordTokenExpiresIn`) and the session freshness window are set
  explicitly in `applicationAuthSessionPolicy.ts` and are shared by the realm and the headless API.
- Linked social accounts (`/headless/v1/account/connections*`) are authorized with the application
  user's access token in the `zaytra-end-user-access-token` header, because `Authorization` is taken
  by client authentication. The token is validated by `ApplicationTokenValidationService` and must
  belong to the same client. Its `sid` is the Better Auth session created by the headless sign-in.
  IAM resolves the live identity, verified email and connection in the selected realm. The
  `providerSession.ts` helper signs a cookie only for the resolved owner and session. The internal
  `/list-accounts`, `/link-social` and `/unlink-account` calls retain the provider's session,
  sensitive-session and fresh-session checks respectively. Consent renewal uses the same helper.
  These requests omit unrelated browser cookies. Freshness (10 minutes) matches the session policy
  (`freshAge`). Internal calls pass `disableRefresh=true`, so reading the list of links with an old
  session does not extend it.
- Linking requires a browser: the provider state is stored in a cookie on the IAM host. The
  transition URL is a bearer link that is not bound to the user's browser, so `link` requires a
  verified email (`403 verification_required`): otherwise an outsider could register someone else's
  email without verification and link the email owner's provider account to this account by sending
  them the link. `link` issues a one-time `launch` ticket for 60 seconds
  (`application_headless_account_ticket`, only the SHA-256 is stored); the
  `account/connections/launch` transition consumes it, checks the session and forwards the state
  cookie to the browser without the session cookie. The Better Auth callback returns the browser to
  `account/connections/return` with a `return` ticket, and from there to the customer application's
  `return_uri` with `connection=linked` or a public `connection_error`. `return_uri` must have the
  origin of one of the client's `redirect_uri` values.

## Deviations from the original plan

- A blocked user gets `invalid_grant` to keep accounts indistinguishable.
- `user_exists` on password registration is deliberately kept in v1.
- The `login_hint` field has been removed from the transaction start contract: IAM does not use it.

## Account authority and delivery

Each realm has its own route manifest. The public surface omits library session endpoints and
projects protocol responses onto an allowlist. Headless account calls carry Basic credentials and
the user access token for that client. Trusted service provisioning explicitly assigns account
scopes; the administrator-managed web client receives all of them because it is the application's
own server, and each transaction still requests only the scopes it uses. The effective permissions
reflect the current grant, resource, client and consent on every request. A refresh does not count
as a new sign-in.

Registered origins can use Platform discovery, JWKS, token and userinfo routes without cookies. A
browser navigation back to a client rechecks that the client is active and still registers the
origin named by its signed link or account ticket. Platform discovery advertises Basic client
authentication and omits social connections.

Each client supplies a registered-origin verification or confirmation page. Admin transfers the
ticket into a short-lived encrypted HttpOnly cookie and strips it from the URL. Confirmation of a
new address requires a separate form submission in the initiating session with its current token.
Registration verification is a separate operation.

## Account self-service for embedded UI

The `@zaytra/auth` components need the same operations a hosted account page offers. Two operations
complete the set: `account/password/set` lets an identity that signed up with a social provider or
an email code add a password (fresh session, `account.credentials.write`), and
`account/profile/update` replaces the first and last name of an application user
(`account.profile.write`, application realms only; platform profiles stay in the Admin GraphQL API).
Profile reads use the standard userinfo endpoint.

## Consequences

- Server integrations use the configured issuer and documented OAuth endpoints directly.
- A blocked user receives invalid_grant to keep accounts indistinguishable.
- Audit events retain the headless channel, method and outcome for each sign-in attempt.
- A headless sign-in session is not extended (Better Auth has no cookie), so it lives exactly for
  the application session lifetime from sign-in.
