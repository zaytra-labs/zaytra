---
id: "o9cn"
type: contract
title: Operator console served by the Admin server
service: iam
owners:
  - iam
  - admin
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/shared/soc2-ready/s05-authentication]]"
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
  - "[[specs/canonical/services/iam/contract-operator-access]]"
  - "[[specs/canonical/shared/project-structure]]"
  - "[[specs/canonical/shared/admin-extensions-runtime]]"
related_adrs:
  - "[[specs/docs/adrs/admin-platform-oauth]]"
api:
  - ops:Mutation.testSystemMail
  - ops:Query.operatorExtensions
  - ops:Query.organizationDirectory
implementation:
  - admin/src/server/hosts/index.ts
  - admin/src/server/hosts/surface.ts
  - admin/src/server/ops/gateway.ts
  - admin/src/app/api/ops/graphql/route.ts
  - admin/src/app/layout.tsx
  - admin/src/registry/registry.ts
  - admin/src/proxy.ts
  - admin/src/server/auth/platform-auth.ts
  - packages/auth/src/server/handler.ts
  - admin/src/domains/ops/domain.tsx
  - admin/src/domains/ops/shared/client/ops-apollo-client.ts
  - admin/src/domains/ops/shared/session/operator-session.tsx
  - admin/src/domains/ops/shared/session/ops-session-boundary.tsx
  - admin/src/domains/ops/shared/components/ops-error.tsx
  - admin/src/domains/ops/shared/layouts/ops-layout.tsx
  - admin/src/domains/ops/shared/layouts/ops-user-menu.tsx
  - admin/src/domains/ops/shared/layouts/use-ops-navigation.tsx
  - admin/src/domains/ops/shared/extensions/operator-extensions.tsx
  - packages/service-config/src/admin-shell.ts
  - packages/service-config/src/ops-routes.ts
  - packages/zaytra/src/bin/project-env.ts
  - packages/zaytra/src/bin/runtime.ts
---

## Requirements

### BR-o9c1 — The Ops console has its own host on the Admin server

When the project declares `admin.ops`, the Admin server must serve the operator console only on the
configured Ops origin. Its hostname must differ from the Admin hostname, its issuer must be the
`/auth/ops` issuer of the same IAM, and its client secret, cookie keys and gateway token must differ
from the Admin credentials and from one another; no cookie key of either client may equal a secret
of the other. On the Ops host the server must use the `zaytra-ops` client and offer only sign-in,
including a platform second factor, renewal and sign-out; enrolling a factor, registration, recovery
and account pages must stay in Admin, and those pages redirect there. The Ops host must not serve
tenant pages, the Admin GraphQL path or extension modules. The Admin host must not serve Ops pages
or Ops GraphQL. Console pages are Admin registry modules of the Ops surface: the server resolves a
path only among the pages of the surface of the request host. A request for the Ops host must be
recognized by its configured host, compared without case, a trailing dot or the default port, before
any Ops credential is read. The launcher must give the Admin server the variable that names the Ops
origin.

#### SC-o9c1 — Two hosts, one server

A project declares `admin.ops` with `https://ops.example.test`. A browser on the Ops host opens
`/organizations` and receives the console page with a script policy limited to its own origin, and
its sign-in attempt is a `zaytra-ops` attempt. Requests on the Ops host for account recovery,
account self-service or an extension module are refused or redirected to Admin. The same paths for
Ops pages and Ops GraphQL on the Admin host return 404. Only the Admin server child receives the Ops
cookie keys; the Admin gateway child receives no Ops credential.

### BR-o9c2 — Ops GraphQL forwards one signed operation

The Admin server must accept Ops GraphQL only from the Ops origin as a same-origin JSON POST with
the Admin request header and the operator's bearer token. It must find the owning service of the
root in the Ops route manifest, exchange the bearer token with IAM for a context signed for that
service and request body, and forward only the query, variables and operation name with that
context. Fragments of the request are inlined, so the service receives one definition within its
token limit. The bearer token, the gateway token and request extensions must never reach the owning
service, and a service answer without a GraphQL result is a service fault, never a success. A tenant
for a root that needs one must be named only through the signed context target.

#### SC-o9c2 — Reading a billing account

An Owner opens an organization. The console asks for its billing account with the organization as
the target. IAM signs a context for Billing that carries the target, Billing receives the signed
context and the unchanged operation without the operator token, and the result is returned to the
browser.

### BR-o9c3 — Unroutable or unauthorised operations are refused before execution

The Admin server must refuse, without contacting IAM or a service, a request whose document is not
exactly one query or mutation with one unaliased root field, has definitions other than that
operation and fragments, spreads a fragment at the root, asks for introspection, cannot be parsed,
or names a root absent from the route manifest. Fragments below the root field are allowed. A token
that IAM reports as expired before execution must be answered with `TOKEN_EXPIRED` and the
`x-zaytra-execution: rejected` header so the console can renew it and send the operation once more.
A token IAM no longer accepts must end the Ops session, and an operator without the capability must
receive `ACCESS_DENIED`. Console navigation must show only sections whose capabilities the operator
holds, and the console must not read a root the operator's role cannot read. The console must show
the operator's role in the menu that ends the session. Every write that the Ops API accepts with a
command key must carry one, keep it until the operation is answered, and start a new one after any
answer, a refusal included.

#### SC-o9c3 — A batched request

A script on the Ops host posts two root fields in one document. The server answers 400
`SINGLE_ROOT_REQUIRED` and neither IAM nor any service receives it. Later the operator's access
token expires; the next read is answered with `TOKEN_EXPIRED`, the console renews the token and the
read succeeds without a second sign-in.

### BR-o9c5 — A refused write asks for a recent sign-in

When IAM requires a recent sign-in for an operation, the Admin server must answer with
`REAUTHENTICATION_REQUIRED` and must not call the owning service. The console must open the sign-in
confirmation over the current page and keep the entered data. It must not repeat the operation by
itself, and a cancelled confirmation must not open again until the next refusal.

#### SC-o9c5 — Revoking a colleague after a long shift

An operator who signed in an hour ago revokes an assignment. The console shows the confirmation and
the list behind it stays in place. After a password and a second factor the operator repeats the
action and it succeeds. If the operator cancels instead, nothing changes.

### BR-f8oc — A first factor setup is part of required sign-in

The Ops host must offer first enrollment when the instance requires MFA and the authenticated
operator has no factor. This exception must not expose ordinary account management, registration,
password recovery or the operator session before completion.

#### SC-f8oc — Restricted setup on the Ops host

A password-authenticated operator with no factor can register an authenticator during mandatory
sign-in. No access token or console session is issued at this step. The Ops account-management and
factor removal routes remain unavailable.

### BR-o9c4 — The console shows what an operator action leads to

Settings, maintenance and instance limits must be edited on the settings page. A change must be
saved only when its form is valid, and discarding must return the stored values. A hold, a payload
disclosure and a change of organization limits must require a reason. Requesting a deletion must
require the handle of the organization. A pending deletion must show the purge deadline as the end
of the recovery period, and an ownership proposal must be offered only for an active organization. A
workflow run must have its own page, and a run that is no longer retained must be reported as such.

#### SC-o9c4 — An Owner requests a deletion and restores the organization

An Owner opens an active organization, requests its deletion and types its handle. The page shows
the purge deadline until which the organization can be restored and stops offering an ownership
proposal. After the restore the organization is active and the proposal is available again. The
address of an unknown workflow run says that the run is not retained.
