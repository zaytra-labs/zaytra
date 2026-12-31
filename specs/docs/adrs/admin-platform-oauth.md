---
title: Admin as a confidential platform OAuth client
status: proposed
related:
  - specs/canonical/services/iam/contract-admin-oauth
  - specs/docs/adrs/iam-live-authorization
---

# Admin as a confidential platform OAuth client

## Decision

Next.js mediates login, renewal and account commands. It authenticates to IAM using
`client_secret_basic` and sends the configured Admin resource. IAM owns the grants and their
revocation. A browser page keeps only a short-lived access token, its expiration and a digest of the
verified realm, subject and session. Apollo uses that token for JSON and multipart requests. Current
profile loading precedes tenant selection.

Each attempt has an authenticated encrypted cookie with the state, nonce, S256 verifier, channel,
return path and current transaction identifier. IAM enforces single use. After login one encrypted
cookie holds the refresh token and login binding. Its deadline comes from IAM. The server verifies
the public issuer even when it contacts IAM over a separate private origin. It never follows a
redirect while sending credentials.

## Offline access

The first-party Admin needs a session across page reloads. Before login the user sees the duration
and purpose of that access. Continuing with the displayed sign-in action authorizes Admin to renew
the session. Admin binds that decision to a headless attempt and uses authorization code, `openid`
and `offline_access` under
[OpenID Connect Core section 11](https://openid.net/specs/openid-connect-core-1_0.html#OfflineAccess).
An IAM client setting alone cannot replace this interaction. A client without consent must not
request offline access. IAM binds the refresh token to the session. Admin rejects an incomplete
token response.

## Operations

Register the exact public Admin callback `/api/auth/callback`. Use the same cookie keys on all
replicas. Publish a new 32-byte random key in the server-only map before activating its key ID. Keep
the prior key only for the remaining cookie lifetime, then remove it. Losing a key requires
reauthentication. Use an ingress that overwrites the configured client address header on every
request and never logs query strings or credentials. Serve the public issuer on its own IAM origin.
Route the Admin GraphQL path to the gateway and the Admin authentication prefix to Next.js.

With the integrated runtime, leave `admin.auth.client_ip_header` unset for direct connections. The
launcher overwrites `x-zaytra-client-ip` with the socket peer. Set `client_ip_header` to
`x-forwarded-for` only behind an external ingress that overwrites this field with the verified
client address. Restrict access to the listener to that ingress. This explicit choice also applies
when the launcher sits between that ingress and Next.js. The standalone development server uses
loopback when the header setting is absent. Only development may read cookie keys from `.env.admin`.
Staging and production receive the keys from the deployment environment.

A page shares one refresh promise. There is no shared session store, background retry, or cross-tab
lock. Concurrent exchanges and a lost rotation response can require sign-in again. A late cookie
response can replace a newer login. IAM still checks revocation on each use. A different login
invalidates outstanding work and cached data. If logout cannot be confirmed the user sees that the
remote session might remain live.

## Client isolation

Admin uses `zaytra-admin`, `urn:zaytra:admin` and `/auth/platform`. The operator client uses
`zaytra-ops`, `urn:zaytra:ops` and `/auth/ops`.

## Instance MFA

The instance Owner controls the optional-by-default requirement on Admin and Ops. IAM installs one
revision for the shared realm and closes sessions that lack second-factor evidence when the
requirement starts. The original password session can only enroll a factor. Better Auth's two-factor
plugin owns the authenticator, backup codes and the subsequent challenge. Only a new sign-in with
a consumed challenge can issue a grant under this policy. Registration, recovery and social
authentication do not confer second-factor evidence. The policy leaves application realms alone.

## Operator console

The same Next server serves the operator console when the project declares `admin.ops`, but only on
the Ops origin. IAM requires its hostname to differ from the Admin hostname, so the browser keeps
the two sessions apart: host-only cookies, `BroadcastChannel`, Web Locks and storage are per origin,
and code that Apps load into the Admin origin through Module Federation cannot read an operator
token. The request host selects the OAuth client, cookie keys and pages. The Ops host offers only
sign-in including required first enrollment, renewal and sign-out. Registration, recovery and
account settings stay in Admin. It serves
no tenant pages, no Admin GraphQL path and no extension modules, and its pages allow scripts only
from their own origin. The Admin host never serves Ops pages or Ops GraphQL.

The console is built from the same mechanisms as Admin. Its pages are registry modules of domains
with `surface: "ops"`; the root layout reads the surface from the request host, and the registry
matches paths and builds the sidebar only from the domains of that surface, so the two hosts may use
the same paths. Sidebar items name the operator capability they need. Each module keeps the Admin
GraphQL layer (`graphql/` with queries, mutations and operation types over the generated Ops schema
types in `src/graphql/ops-types.ts`, and `hooks/` that own the Apollo calls), opens forms in the
modal stack with `ModalFrame` and `useModalForm`, confirms dangerous actions with `useConfirm`, and
takes command keys from `useCommandKeys` and `useDeletionKey`. Service UI reaches the console through
the operator slots of `@zaytra/admin-contract`: IAM returns the operator extensions the operator's
capabilities allow, and the console mounts the modules built into the shell with an Ops GraphQL
adapter that targets the organization of an organization slot.

Ops GraphQL is a route handler of the server on the Ops host, `/api/ops/graphql`. It accepts one
operation with one root field, finds the owning service in `ops-routes.json` written by
`zaytra schema`, exchanges the operator's access token at IAM `/internal/ops/context` with the
`OPS_GATEWAY_TOKEN`, and forwards the operation with the signed context to
`<service>/internal/ops/graphql`. The access token and the gateway token never reach a service, and
a Billing root names its organization only through the signed target. The server therefore holds the
Ops client secret, the Ops cookie keys and the gateway token, and the launcher gives them only to
the Admin child and only when `admin.ops` is declared.

A local development stack needs two hostnames as well, for example `localhost` for Admin and
`127.0.0.1` for Ops, because IAM accepts plain HTTP only on loopback names.
