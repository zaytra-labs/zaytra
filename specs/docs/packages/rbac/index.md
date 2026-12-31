---
tags:
  - package
  - rbac
  - authorization
related:
  - specs/docs/packages/service-runtime/decorators
  - specs/docs/architecture/multi-tenancy
---

# RBAC

Zaytra uses Casbin for role-based access control. Permission checks are performed at the service
boundary, taking into account the organization, project, resource, and current user.

## Rules

- Authorization does not replace tenant isolation: both checks must be performed.
- A resolver passes the operation to an authorizable script or service layer.
- Permission and resource domains use stable identifiers.
- A missing permission returns a safe domain error without revealing another tenant's resource.
- System and custom roles follow the documented hierarchy and owner constraints.

## Authorization snapshots in IAM

For each decision `AuthorizationStateReader` issues one parameterized statement on the connection
selected by the IAM transaction manager. Keep the inputs as ordered tuples and deduplicate only the
read keys. Include the org pair for every requested project pair. Missing data under a covered key
denies access. A missing dependency in the request, an invalid relationship or a failed database
read is an error. Reconstitute plain data with `restoreSnapshot` before using it. Never serialize
the policy, an Enforcer, session data, lookup emails or transaction state.

`snapshotRbacCatalog()` returns the fixed catalog for this evaluation. Its fingerprint includes the
model version, resources, actions and effective system grants. `createRbacCatalog(contributions)`
builds an independent catalog for tests. Custom role permissions must stay in their scope. Treat
`disabledGrantCount` as a count of retained entries absent from the current catalog. Before
registering a removed resource again, review the affected roles, users and projects. Remove or
replace unwanted grants before activating that name.

`AuthorizationPolicy` applies readiness and subject checks. Casbin evaluates exact role assignments,
the explicit project grants of the system org administrator and the action hierarchy. Effective
permissions in an issued context include only the selected organization and project. A role view
instead contains the declared grants, including a stored resource that is currently disabled.

## Transactional consumers

Use `commandAuthorization` for an operation with a verified subject. Resolve known self-targets and
check the actor before looking up recipients. The write path acquires the parent lock first, then
projects by ID, accounts by ID, memberships, role rows, permission rows and assignments. A project
change holds a shared parent lock and protects the affected projects exclusively. An organization
change takes the stronger parent lock. On dependency drift, a savepoint releases the attempt's locks
before a fresh attempt. Persistent drift fails the command.

| Operation                                 | Additional facts for the final decision                                                                                                      |
| ----------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------- |
| Organization creation                     | Exact platform account. Creation uses the verified user and the role catalog.                                                                |
| Profile, ownership, organization deletion | Profile only for fields. For transfer, both membership IDs and the recipient's system org assignment. Deletion requires the current owner.   |
| Invitation and first grant                | Email match by position after admission, membership, previous assignment and all target roles by exact domain and name.                      |
| Change, revocation and removal            | Current membership and assignment IDs. Include all existing system org administrators when the minimum could change.                         |
| Project creation, update and deletion     | Parent and creator membership for creation, selected project for update, target project and organization authority for deletion.             |
| Role creation, update and deletion        | Scope and exact name on creation, immutable ID on update or deletion, actor in the resolved domain and the complete replacement if supplied. |

After the last lock, use a fresh statement, repeat the complete decision and keep the locks through
commit. `transition` applies the same checks to the initial and current facts in both preview and
write phases. Map position-local membership and assignment references to the returned IDs. Any
mismatch in the returned rows or final state aborts the transaction.

## Freshness and failure boundaries

Single, batch and local workflow decisions read current facts. The gateway resolves every Admin
request through IAM, verifies the catalog fingerprint and signs the returned context. Resolve
mutable data through current IDs and readiness checks.

An invalid typed organization ID fails the GraphQL field with `INVALID_ID`. An unsupported tuple or
absent capability returns a denial with a safe reason. Infrastructure errors fail the field at its
actual response path. A batch has no partial success on infrastructure failure. Expected write
refusals identify the original operation and field, while a consistency failure aborts the group.
The gateway returns `401` for invalid identity or selection and `503` when it cannot produce a valid
bounded context.

## Related documents

- [[specs/docs/packages/service-runtime/decorators|Authorization decorators]]
- [[specs/docs/packages/service-runtime/errors|Authorization errors]]
- [[specs/docs/architecture/multi-tenancy|Multi-tenancy]]

## Measuring authorization

Run `yarn tsx --conditions=zaytra-source services/iam/benchmarks/admin-context.ts` from the
repository root to compare signed payload sizes and measure a cold Casbin evaluation over synthetic
catalogs. The signed version 3 form records the highest action for each exact domain and resource.
It requires a complete action hierarchy, matching catalog fingerprint, at most 1,024 pairs and a
signed header of at most 16,384 bytes. Resource names retain their full prefixes. Wildcards are
unsupported.

IAM owns snapshot acquisition, Casbin evaluation and permission expansion. The gateway signs
verified results. Services use the shared context authorizer with their own tenant selection.
Telemetry uses bounded phase and outcome labels.

## Operator grants

The instance capability catalog is separate from Casbin tenant resources. A service may declare
exact capabilities and assign them to built-in or custom roles under `contributions.rbac.operator`.
For example, a service can add the following contribution.

```ts
operator: {
  capabilities: ["reports.exports:read", "reports.exports:write"],
  roleGrants: {
    Auditor: ["reports.exports:read"],
    ExportManager: ["reports.exports:write"],
  },
}
```

The service must declare every capability it grants. An ExportManager in this example has no
implicit read access. An operator assignment has no effect on organization membership.
