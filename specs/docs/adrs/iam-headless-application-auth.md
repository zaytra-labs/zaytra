---
title: Headless authentication of application users through a server-side web client
status: accepted
related:
  - specs/canonical/services/iam/contract-application-headless-auth
  - specs/canonical/services/iam/contract-application-phone-otp-auth
---

# Headless authentication of application users through a server-side web client

## Context

A customer application builds its own sign-in forms and cannot use the IAM hosted UI. The direct
Better Auth JSON routes (`/sign-in/email`, `/sign-in/email-otp`, `/sign-in/social` and so on) create
a Better Auth session in the browser, bypass the OAuth authorization code flow, do not bind steps to
the authorization parameters and rely on the browser IP, which the server-side client does not see.

The approach follows the IETF draft
[OAuth 2.0 for First-Party Applications](https://datatracker.ietf.org/doc/draft-ietf-oauth-first-party-apps/)
(authorization challenge endpoint): the first-party client collects credentials in its own UI, and
the authorization server responds with an authorization code that is exchanged for tokens in the
usual way.

## Decision

- The headless API is available at `/headless/v1/*` on the application auth host and only for a
  service-managed web client (`headlessEnabled=true`, confidential, `skipConsent`). The flag is set
  when such a client is created and is read-only in the Admin API. Public clients and browser
  requests (`Origin`) are rejected.
- The client authenticates with `client_secret_basic`. Rotating the secret of a customer
  application's web client keeps the previous secret valid for 24 hours (`previous_client_secret`),
  so that the customer application's server can switch over without signing out application users.
  If a leak is suspected, rotation with `revokePrevious` revokes the previous secret immediately.
  Administrator-managed clients do not get the window. On `/oauth2/token`, `/oauth2/introspect` and
  `/oauth2/revoke`, the previous secret is substituted into the Better Auth Drizzle adapter via
  `AsyncLocalStorage`, without changing the code of the `oauth-provider` plugin. This works as long
  as the plugin reads the client via `adapter.findOne`; `cachedTrustedClients` must not be enabled,
  otherwise the substituted hash would end up in the module cache.
- A transaction is an `application_authorization_context` row with `channel='headless'`. It stores
  the authorization parameters, rotates an opaque identifier on every step and ends after five
  failed attempts. Rotation extends the transaction by 10 minutes, but not beyond 30 minutes from
  creation (`started_at`). The hosted UI uses the same table with `channel='hosted'` and does not
  see headless transactions.
- Steps call internal Better Auth endpoints with a signed `oauth_query`; the `oauth-provider`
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
  REST API). The connection takes `cache.upstash_url` and `cache.upstash_token` from `config.yml`,
  the same settings as the cache. Outside the sandbox environment (`development`) the service does
  not start without them, and an unavailable store prevents the runtime from becoming ready
  (BR-r9l1). Lua atomically checks and increments the counter with a TTL from the first allowed
  request. `peek` does not create keys, does not consume the limit and does not extend the TTL.
  Rejections do not increment the counter and do not extend the TTL. This keeps the full interval
  between code sends, including calendar minute boundaries. Only sandbox uses process memory. The
  failure policies of individual limits are kept; mandatory checks return a temporary error when the
  store fails.
- On `/oauth2/token`, the `zaytra-end-user-ip` header is accepted only from an authenticated client
  with `headlessEnabled`; the limit is then counted by the application user's IP plus the shared
  client limit. Other confidential clients are limited by the request IP, as before.
- Social sign-in: the `social/start` step issues a one-time transition ticket for 60 seconds. The
  browser opens `social/launch`, which consumes the ticket and the transaction, creates an error
  ticket and redirects to the provider. A provider error returns the browser to `redirect_uri` with
  `error`, `state` and `iss`. The `social/start` response does not carry a new transaction
  identifier: an abandoned social sign-in requires a new transaction. If Better Auth cannot read the
  state on the callback (the cookie is missing or has expired), it sends the browser to the hosted
  `/error`: the transaction cannot be determined from such a response. The `social/launch` and
  `social/error` transitions are limited by the browser IP.
- Sign-out revokes the session by the refresh token or `id_token_hint` of the same client and always
  responds with `200 logged_out`.
- The direct Better Auth JSON routes for sign-in, registration and password reset are closed at the
  public boundary. Links from emails (`GET /verify-email`, `GET /reset-password/:token`) and
  provider callbacks remain.
- Password reset mirrors the hosted UI, but the new password page belongs to the customer
  application. The `password/forgot` step accepts a `reset_uri` of the same origin as the
  transaction's `redirect_uri`. Better Auth checks `redirectTo` against trusted origins, so the
  email contains the IAM `password/reset-link` transition with a signed link (`ref`, an HMAC from a
  separate purpose secret, valid for the lifetime of the reset token). The transition appends the
  token or `error=invalid_token` to `reset_uri`. The new password is set by
  `POST /headless/v1/password/reset` outside the transaction: the link is often opened in a
  different browser, and a transaction lives no longer than 30 minutes. On reset, Better Auth ends
  all of the user's sessions (`revokeSessionsOnPasswordReset`), and the customer application's
  tokens can no longer be refreshed.
- Resending the verification email is the `email-verification/resend` step. The link leads through
  the signed `email-verification/link` transition to the customer application's `verify_uri`, and
  without `verify_uri` to the hosted `/verified`, like the registration email. The step and the
  hosted page use their own resend limits, separate from the password reset limits.
- Better Auth sends a reset or verification email only to an existing user, so a send failure (other
  than `429`) reveals that the email exists. In this case the step responds the same way as on
  success (`reset_link_sent` or `verification_sent`), and the failure is recorded in the audit as
  `delivery_unavailable`.
- The reset token lifetime (`resetPasswordTokenExpiresIn`) and the session freshness window are set
  explicitly in `applicationAuthSessionPolicy.ts` and are shared by the realm, the hosted UI and the
  headless API.
- Linked social accounts (`/headless/v1/account/connections*`) are authorized with the application
  user's access token in the `zaytra-end-user-access-token` header, because `Authorization` is taken
  by client authentication. The token is validated by `ApplicationTokenValidationService` and must
  belong to the same client. Its `sid` is the Better Auth session created by the headless sign-in.
  The cookie of this session is signed inside IAM with the realm secret (`better-call` format) and
  is passed only to the internal `/list-accounts`, `/link-social` and `/unlink-account` calls.
  Freshness (10 minutes) matches the hosted page (`freshAge`). Internal calls pass
  `disableRefresh=true`, so reading the list of links with an old session does not extend it.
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

- A blocked user gets `invalid_grant`, as in the hosted UI, rather than a separate `403`: this keeps
  accounts indistinguishable.
- `user_exists` on password registration is deliberately kept in v1.
- Better Auth session routes (`/get-session`, `/sign-out` and others) are not closed yet: the hosted
  UI relies on them.
- The `login_hint` field has been removed from the transaction start contract: IAM does not use it.

## Consequences

- E2E suites that call the closed JSON routes directly need to be moved to the hosted UI or the
  headless API.
- Audit of sign-in, registration and code requests is written in both channels in the same form with
  the `channel` and `method` fields, including the `rate_limited` and `transaction_expired`
  outcomes. The `transaction_start` event is written on every opening of the sign-in form and
  noticeably increases the audit volume; this is accepted for the sake of brute-force
  investigations.
- A headless sign-in session is not extended (Better Auth has no cookie), so it lives exactly for
  the application session lifetime from sign-in.
