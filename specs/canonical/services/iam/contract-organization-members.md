---
id: "omem"
type: feature
title: Organization membership and assignment identities
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Organization.members
  - Membership.members
  - Member.id
  - Mutation.organizationUpdate
implementation:
  - services/iam/src/workflows/organization-update/dto/OrganizationUpdateWorkflowInput.ts
  - services/iam/src/workflows/organization-update/organizationUpdateOutcome.ts
  - services/iam/src/workflows/organization-update/organizationUpdateAudit.ts
  - services/iam/src/workflows/organization-update/organizationUpdateTransaction.ts
  - services/iam/src/workflows/organization-update/organizationUpdatePlanner.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - services/iam/src/resolvers/admin/organizationGlobalId.ts
  # OrganizationMember, edge and connection bindings
  - services/iam/src/api/graphql-admin/resolvers/index.ts
  - services/iam/src/services/membershipRead.ts
  - services/iam/src/resolvers/admin/OrganizationMemberResolver.ts
  - services/iam/src/repositories/organization/roster.ts
  - services/iam/src/resolvers/admin/ResolverRegistry.ts
  - services/iam/src/repositories/organization/organizationReadiness.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/authorization/authorizationSnapshot.ts
  - services/iam/src/scripts/organization/AuthorizeScript.ts
  - services/iam/src/repositories/models/authorization.ts
  - services/iam/src/authorization/accessScope.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/api/graphql-admin/schema/membership.graphql
  - services/iam/src/resolvers/admin/OrganizationResolver.ts
  - services/iam/src/resolvers/admin/MembershipResolver.ts
  - services/iam/src/resolvers/admin/MemberResolver.ts
  - services/iam/src/resolvers/admin/OrganizationMutationResolver.ts
  - services/iam/src/loaders/MemberLoader.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/workflows/organization-update/OrganizationUpdateWorkflow.ts
  - services/iam/src/runtime-declaration.ts
  - services/iam/src/api/graphql-admin/resolvers/types.ts
  - services/iam/src/authorization/organizationTransitions.ts
  - services/iam/src/loaders/RoleLoader.ts
  - services/iam/src/repositories/organization/roleViews.ts
  - services/iam/src/resolvers/admin/IAMType.ts
  - services/iam/src/resolvers/admin/RoleResolver.ts
  - services/iam/src/services/organizationCommand.ts
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
tags:
  - admin
  - graphql
  - authorization
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/contract-ownership]]"
---

## Requirements

### BR-om01 — A user, a membership and a role assignment have separate identities

An owner, a blocked member and a member with no remaining assignment must each occupy one seat.
Grants, revocations and transfers between existing members must not change this total.

Changing the account email must preserve its membership ID and role assignments. A pending
replacement address cannot receive invitations before confirmation.

An invitation must resolve the verified address of an active platform account. An application
account with the same address cannot receive the membership.

Membership removal and ownership transfer must observe the same closure decision as grants under
BR-rb07.

A `User` ID must identify the platform account. Input `userId` and `newOwnerId` must refer to that
account. An `OrganizationMember` ID must identify the membership for its lifetime, including time
without a role. A `Member` ID must identify one role assignment in one domain. Changing the role
must preserve the assignment ID. Revocation must end that assignment. Removing and inviting a user
again must create a new membership. Each ID must use its own registered global type and the
identifier of the corresponding record.

#### SC-om11 — A membership outlives the last assignment

A user has a membership and one role. After changing the role the assignment has its original ID.
After revocation the membership keeps its ID. A later grant creates a new assignment with another
ID. Removing the member and inviting the same account again gives it a new membership ID and leaves
the user ID unchanged.

#### SC-om12 — An assignment ID is not a user ID

A caller passes a `Member` or `OrganizationMember` global ID as `userId`. Input validation rejects
the ID at that field before the operation starts, even if its underlying value matches a user ID.

#### SC-i4om — Access changes at capacity

An owner adds a project role to an existing member, removes it and blocks that account. The
organization remains full. A new invitation requires a membership removal or a higher limit.

### BR-om02 — Organization membership is visible independently of assignments

`Organization.members` must be a paginated connection of `OrganizationMember` objects with `id`,
`user` and `isOwner`. IAM must verify the live organization, the tenant and `org.members:read`
before fetching rows or counts. Each membership must count once regardless of the number of roles.
`Membership.members` must remain the list of assignments in its exact organization and domain. A
denial must preserve the complete GraphQL response path, including any aliases. Reading either
collection must never create a membership or an assignment. The connection must accept first with
optional after or last with optional before, with sizes from 1 through 100. It must order
memberships by creation time and ID ascending in both directions. Each page must use a single
snapshot for permission, rows and total count. A cursor must match the organization, collection
version and ordering.

#### SC-om13 — Paging includes a member with no access

An authorized reader pages through three memberships. One member has no roles, one has only a
project role and one has both organization and project roles. The pages contain three distinct
membership IDs, the same total count of three and the correct owner flag. The organization domain
lists one assignment and the project lists two. Revoking the last role leaves the member on the
organization connection.

#### SC-om14 — A project assignment does not grant access to the organization roster

A caller can read a project but lacks `org.members:read`. They cannot read membership rows or
counts. A foreign organization, a pending organization or a cursor from another organization cannot
expose those data either.

### BR-om03 — Operation results and audit identify the same object

When a successful grant or role change leaves the assignment unchanged, its position must still
identify the existing Member. It has no audit entry and must retain the original assignment ID on
replay.

For each changed position, decoding `operationResults.entityId` must yield the type and original ID
of its audit target. `fields` must identify the `Organization`, `ownership` the receiving `User`,
`INVITE` and `REMOVE` the `OrganizationMember`, and `GRANT_ACCESS`, `CHANGE_ROLE` and
`REMOVE_ACCESS` the `Member` assignment. A removal must identify the object that existed before
deletion. Affected platform user IDs must stay separate in `affectedUserIds`. An invitation must
describe all assigned domains in one audit position. The nested `member` on an invitation refers to
the first assignment in input order.

#### SC-om15 — A two-domain invitation exposes four distinct identifiers

An invitation grants roles in two domains. The user's ID, the new membership ID and both assignment
IDs are distinct. Its result and single audit target identify the membership. The nested member has
the first assignment ID and the audit contains both domains in that position.

#### SC-om16 — Grant, change, revoke and remove target the corresponding records

A member receives a project role, changes role and loses access. Each result and audit target
identifies the same assignment through revocation. Removing the member then identifies the original
membership. None of these target IDs encodes the account ID as a membership or role assignment.

#### SC-om17 — Profile and ownership identify different entities

An owner updates the display name and transfers ownership in the same request. The first result and
audit target identify the organization. The second pair identifies the receiving user. Both users
affected by the transfer are listed by account ID.
