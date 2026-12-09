---
id: "ipok"
type: feature
title: "Admin API query `UserQuery.authorize`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - UserQuery.authorize
implementation:
  - services/iam/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-gl4e — The decision is computed only for the current platform subject

`UserQuery.authorize` must use the subject of the live platform session of the current request. The
client must not be able to pass, substitute or indirectly select another `subject` via the input,
the Admin context, an organization selector or a header. In the absence of a platform session, with
a revoked session or with an application realm user credential, the field must return a non-null
payload with `allowed: false` and a non-null safe `deniedReason`, without reading policies on behalf
of an arbitrary user.

#### SC-a4o1 — Checking the current user

A platform user passes a valid authorization tuple. The field computes the decision only for this
user's ID from the confirmed session, even if other request attributes contain another user's ID.

#### SC-c1b4 — Anonymous check

A client without a platform session passes a syntactically valid input. The response contains
`allowed: false` and a non-empty `deniedReason`; Casbin, owner and site-admin permissions are not
evaluated for an empty or substituted subject.

#### SC-p31t — An application user is not a platform subject

An application realm user passes their valid access token and checks a known organization
permission. The response stays negative, does not map the application user to a platform user and
does not use their application membership as Admin RBAC.

### BR-fpgv — The organization ID and the authorization tuple are strictly validated

`input.organizationId` must be decoded as a Global ID of type `Organization`; a corrupted ID or an
ID of another type must return a GraphQL error `INVALID_ID` before the policy is consulted. `domain`
must be `org` or `project:<uuid>` of an existing non-deleted project of this organization,
`resource` must be a registered `@zaytra/rbac` resource, and `action` must be a value allowed for
it: `read`, `write` or `admin`. Only project resources are allowed in a project domain; the rules
for whether a project resource is allowed in the org domain must match the single RBAC registry. A
syntactically invalid, non-existent or incompatible tuple must yield a negative payload instead of
performing a weakened check with a wildcard or default values. An inaccessible or foreign project
domain must be indistinguishable from a missing one.

#### SC-0pqw — Valid organization tuple

A user passes an ID of type `Organization`, `domain: org`, a registered org resource and a valid
action. The field passes the normalized tuple to the single authorization mechanism without changing
its scope.

#### SC-2vez — Wrong Global ID type

A Global ID of type `Project` is passed in `organizationId`. The field returns `INVALID_ID` with the
actual response path before checking domain, resource and action and before reading policies.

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
organization. The response contains `allowed: false` with a safe reason before the owner, site-admin
and Casbin bypass; the existence and profile of the foreign project are not disclosed.

### BR-01o4 — Permission is computed from the current owner, site-admin and RBAC state

For a valid tuple, the field must return `allowed: true` if the current subject is a site-admin, the
current owner of the selected organization, or obtains the permission from the live Casbin policies
and role bindings of the same organization and domain. In all other cases the result must be
negative. The action hierarchy must be: `admin` includes `write` and `read`, and `write` includes
`read`; reverse inheritance is not allowed. Policies of one organization must not affect the
decision for another, even with identical role, domain and resource.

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

#### SC-jvqz — RBAC bypass for a site-admin

A platform site-admin passes a valid tuple. The result is permissive, but transport validation of
the ID, domain, resource and action is still performed and does not allow an arbitrary tuple.

#### SC-5ugm — Isolation of organization policies

The same user role allows an action in organization A but is absent in organization B. The checks
return `true` for A and `false` for B; selector B does not reuse the enforcer, owner or cache of A.

### BR-dofj — The authorization payload is fail-closed and does not disclose internals

A permissive result must contain `allowed: true` and `deniedReason: null`. Any expected denial must
contain `allowed: false` and a non-empty reason, which may refer to the requested resource and
action but must not disclose SQL, a stack trace, internal IDs, roles of other users or the existence
of a protected object. An unexpected error loading the policy, owner or site-admin state must fail
the field with a GraphQL error with the actual response path and must not be converted into an
ordinary negative payload. An error must not lead to permission being granted, to caching a positive
result or to reuse of a previous decision.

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
that survives a change of role, ownership or site-admin status.

#### SC-23v0 — A capability check does not confirm the existence of a domain object

A valid tuple refers to an existing and accessible RBAC domain, but the corresponding domain object
of the resource is missing. The field evaluates only the capability in this scope; a permissive
result is not used as a profile, a reference or proof of the domain object's existence and does not
create it.

#### SC-v601 — The permission changed between requests

After a permissive response, the user's role is removed or downgraded. The next GraphQL request
returns the current negative result; a cross-request cache does not retain the previous access.
