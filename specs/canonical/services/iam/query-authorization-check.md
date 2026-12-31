---
id: "ipok"
type: feature
title: "Admin API query `Query.authorizationCheck`"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/contract-security-audit]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/contract-ownership]]"
  - "[[specs/canonical/services/iam/workflow-user-set-admin]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
  - "[[specs/canonical/services/iam/contract-realm-account]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-platform-credentials]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
api:
  - Query.authorizationCheck
related_adrs:
  - "[[specs/docs/adrs/iam-authentication-storage]]"
implementation:
  - packages/rbac/src/metrics.ts
  - services/iam/src/resolvers/admin/organizationGlobalId.ts
  - infra/federation/mask-error.ts
  - services/iam/src/api/graphql-admin/resolvers/index.ts
  - services/iam/src/authorization/authorizationSnapshot.ts
  - services/iam/src/repositories/user/UserRepository.ts
  - services/iam/src/api/graphql-admin/schema/base.graphql
  - services/iam/src/api/graphql-admin/schema/role.graphql
  - services/iam/src/scripts/organization/BatchAuthorizeScript.ts
  - services/iam/src/resolvers/admin/UserQueryResolver.ts
  - services/iam/src/scripts/organization/AuthorizeScript.ts
  - packages/rbac/src/validators.ts
  # authorize and authorizeProtectedResource broker actions
  - services/iam/src/actions/index.ts
  - packages/broker-contracts/src/actions/iam.ts
  - services/iam/src/authorization/AuthorizationPolicy.ts
  - services/iam/src/repositories/auth-session/AuthSessionRepository.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/scripts/organization/dto/AuthorizeDto.ts
  - services/iam/src/scripts/organization/dto/BatchAuthorizeDto.ts
  - services/iam/src/services/authorize.ts
includes:
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-gl4e — The decision is computed only for the current platform subject

A session that has expired according to PostgreSQL must no longer identify the caller, even when the
IAM clock lags behind the database.

`Query.authorizationCheck` must use the subject of the live platform session of the current request.
The client must not be able to pass, substitute or indirectly select another `subject` via the
input, the Admin context, an organization selector or a header. Without credentials the field must
return a non-null payload with `allowed: false` and a safe `deniedReason`. An IAM cookie alone
supplies no credentials. An application token or revoked session must fail at the gateway before
policy evaluation.

#### SC-a4o1 — Checking the current user

A platform user passes a valid authorization tuple. The field computes the decision only for this
user's ID from the confirmed session, even if other request attributes contain another user's ID.
The same decision applies when the authenticated subject is an opaque non-UUID string.

#### SC-c1b4 — Anonymous check

A client without a platform session passes a syntactically valid input. The response contains
`allowed: false` and a non-empty `deniedReason`; Casbin and owner permissions are not evaluated for
an empty or substituted subject.

#### SC-p31t — An application user is not a platform subject

An application realm user passes their valid access token and checks a known organization
permission. The gateway returns 401 `TOKEN_INVALID` without using any application membership to
evaluate Admin permissions.

### BR-fpgv — The organization ID and the authorization tuple are strictly validated

`input.organizationId` must be decoded as a Global ID of type `Organization`; a corrupted ID or an
ID of another type must return a GraphQL error `INVALID_ID` before the policy is consulted. `domain`
must identify a ready organization via `org` or a ready project of that organization via
`project:<uuid>`, `resource` must be a registered `@zaytra/rbac` resource, and `action` must be a
value allowed for it: `read`, `write` or `admin`. Only project resources are allowed in a project
domain. The rules for whether a project resource is allowed in the org domain must match the single
RBAC registry. A syntactically invalid, non-existent or incompatible tuple must yield a negative
payload instead of performing a weakened check with a wildcard or default values. An inaccessible or
foreign project domain must be indistinguishable from a missing one. Permission checks must treat
uppercase and lowercase hexadecimal digits in a project UUID as the same project within the
organization.

An organization history check uses org.audit in the org domain even when the subject has selected a
project. A project audit check uses the explicit project domain.

#### SC-m7u4 — Equivalent project UUIDs

A member has read access to a project. Checking the same permission with uppercase and lowercase
letters in the UUID yields the same decision. A project outside the organization remains
inaccessible in either spelling.

#### SC-0pqw — Valid organization tuple

A user passes an ID of type `Organization`, `domain: org`, a registered org resource and a valid
action. The field passes the normalized tuple to the single authorization mechanism without changing
its scope.

#### SC-2vez — Wrong Global ID type

A Global ID of type `Project` is passed in `organizationId`. The field returns `INVALID_ID` with the
actual response path before checking domain, resource and action and before reading policies. An
Organization Global ID containing a malformed UUID produces the same error.

#### SC-2d30 — The client cannot select the subject

A client adds an extra `subject` field to the GraphQL input or tries to put someone else's ID into
the domain or resource. GraphQL rejects the unknown field or the validator rejects the tuple; the
decision is never computed on behalf of the specified user.

#### SC-8704 — Incompatible domain and resource

A client passes an org resource in `project:<uuid>`, an unknown resource, an unknown action or a
corrupted project domain. The response contains `allowed: false` and a safe `deniedReason`; the
check is not replaced by a wildcard policy and does not become permissive.

#### SC-x9bv — The project domain does not belong to the organization

A client passes a syntactically valid domain of a missing project or of a project of another
organization. The response contains `allowed: false` with a safe reason before the owner and Casbin
bypass; the existence and profile of the foreign project are not disclosed.

### BR-01o4 — Permission is computed from the current owner and RBAC state

An unregistered grant must remain ineffective. Its diagnostic count must not expose role contents in
the authorization response.

For a valid tuple, the field must return `allowed: true` if the current subject is the current owner
of the selected organization, or obtains the permission from the live Casbin policies and role
bindings of the same organization and domain, including the combined project grants under BR-rb04.
In all other cases the result must be negative. The action hierarchy must be: `admin` includes
`write` and `read`, and `write` includes `read`. Reverse inheritance is not allowed. Policies of one
organization must not affect the decision for another, even with identical role, domain and
resource.

#### SC-vab9 — Exact RBAC permission

The user has a live role with the `org.profile:read` permission in the selected organization.
Checking this tuple returns `allowed: true`, and checking `org.profile:write` without a higher
permission returns `false`.

#### SC-7ygn — Action hierarchy

The `admin` permission satisfies `admin`, `write` and `read` requests; the `write` permission
satisfies `write` and `read`, but not `admin`; the `read` permission does not satisfy higher
actions.

#### SC-t349 — Organization owner

The current owner passes a valid tuple of their organization for which there is no separate policy.
The result is permissive. After ownership is transferred, the former owner no longer gets the owner
bypass on a new request without their own RBAC policy.

#### SC-jvqz — An operator has no implicit tenant grant

An operator without a membership passes a valid tuple and receives a denial.

#### SC-5ugm — Isolation of organization policies

The same user role allows an action in organization A but is absent in organization B. The checks
return `true` for A and `false` for B; selector B does not reuse the enforcer, owner or cache of A.

### BR-dofj — The authorization payload is fail-closed and does not disclose internals

A permissive result must contain `allowed: true` and `deniedReason: null`. Any expected denial must
contain `allowed: false` and a non-empty reason, which may refer to the requested resource and
action but must not disclose SQL, a stack trace, internal IDs, roles of other users or the existence
of a protected object. An unexpected error loading the policy, owner state must fail the field with
a GraphQL error with the actual response path and must not be converted into an ordinary negative
payload. An error must not lead to permission being granted, to caching a positive result or to
reuse of a previous decision.

#### SC-p4y5 — Permissive payload

A live permission satisfies the tuple. The response is `allowed: true`, `deniedReason: null` and
contains no additional information about the policy or role that granted access.

#### SC-d6nz — Expected denial

The user does not have the required action. The response contains `allowed: false` and a safe
non-empty `deniedReason` that applies equally to a missing permission and an inaccessible
organization.

#### SC-svb8 — Infrastructure authorization error

The policy store fails during the check. GraphQL returns a field error with the actual response path
and applies the schema nullability in the standard way; the response does not contain a successful
`allowed: false`, does not disclose internal details and does not use a previous positive decision.

### BR-aul2 — Authorize checks a capability without a domain side effect

The operation must only evaluate the authorization tuple against the current state. It must not
create membership or a role, select the tenant for other fields, read the profile of a protected
resource, change a policy, publish an event, start a workflow or treat `allowed: true` as proof of
the existence of a specific domain object. The result must not be cached between requests in a way
that survives a change of role, ownership or membership.

#### SC-23v0 — A capability check does not confirm the existence of a domain object

A valid tuple refers to an existing and accessible RBAC domain, but the corresponding domain object
of the resource is missing. The field evaluates only the capability in this scope; a permissive
result is not used as a profile, a reference or proof of the domain object's existence and does not
create it.

#### SC-v601 — The permission changed between requests

After a permissive response, the user's role is removed or downgraded. The next GraphQL request
returns the current negative result; a cross-request cache does not retain the previous access.

### BR-au81 — The internal batch preserves the decisions of its valid positions

An internal batch must use the requested platform subjects without substituting the caller. It must
retain order, repetitions and the length of the input. A semantically invalid tuple must deny only
that position. The public batch must reject an empty or structurally invalid input. A failed read,
projection or evaluation must produce no decision array. Organization name and ID selectors supplied
together for a single decision must identify the same ready organization.

#### SC-au81 — Mixed decisions preserve order and tenant identity

For a supported tuple in P the answer is positive, a foreign project yields a denial, an org
resource in P yields a denial and the repeated original tuple is positive. Replacing the project
UUID with its uppercase spelling keeps the answer. Combining another organization's name with the
original ID denies the single check without disclosing either tenant.

An earlier command receipt grants no current read privileges. Resolving a returned membership still
requires a current authorization decision.

The gateway preserves both response aliases and the public INVALID_ID code. It uses a fixed message
and omits the submitted identifier, stack and subgraph diagnostics.
