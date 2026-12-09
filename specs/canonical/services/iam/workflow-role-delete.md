---
id: "3a4t"
type: feature
title: "`roleDelete` workflow"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/OrganizationAccessWorkflows.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-rd01 — Deleting a role requires an administrative permission

`roleDelete` must require a verified subject with `org.roles:admin` in the command's
`organizationId`. The verified workflow tenant and the role's organization must match. A missing
context, permission or scope match must end the command before policies and assignments are removed.

#### SC-rd11 — An administrator deletes a custom role

A user with `org.roles:admin` passes the ID of a custom role of their organization. The checks pass,
and the workflow proceeds with the deletion.

#### SC-rd12 — A user with write but without admin

The user can create and update roles but does not have `org.roles:admin`. The deletion attempt
returns `FORBIDDEN`; the role, policies and assignments remain.

### BR-rd02 — Only a found custom role can be deleted

The role must be looked up by the exact `organizationId` and `id`. A missing role or one belonging
to another organization must return `NOT_FOUND` without revealing the other organization's metadata.
A role with `isSystem: true` must return `SYSTEM_ROLE`; system roles cannot be deleted with a
regular command, even by the organization owner.

#### SC-rd13 — A system role is protected

An administrator tries to delete the system role `admin`, `member`, `manager` or `viewer`. The
payload contains `deletedRoleName: null` and `SYSTEM_ROLE`, and the role catalog is not changed.

#### SC-rd14 — A role of another tenant

The command uses the ID of a custom role of another organization. A safe `NOT_FOUND` or access
denial is returned; the other organization's role and its assignments are kept.

### BR-rd03 — Deletion revokes the role's policies and all its assignments

Before the role disappears, the workflow must remove all its permissions and all assignments in the
same organization and domain. The organization membership and these users' roles in other domains
must not be removed. After the commit, no user may keep a permission of the deleted role through a
stale authorization state. Existing assignments must not prevent deleting a custom role: the
operation's contract is a cascading revocation, not a `ROLE_IN_USE` rejection.

#### SC-rd15 — An assigned custom role is deleted

A custom role is assigned to several members of a project domain. After the deletion, the role is
gone, its policies and assignments are removed, and the members lose the corresponding project
access but remain members of the organization and keep their roles in other domains.

#### SC-j3vw — A new assignment competes with role deletion

One command deletes a custom role while another tries to assign it to a new member. Serialization by
role identity and domain allows only a consistent outcome: either the assignment is committed before
the cascading deletion and is revoked as well, or it receives `NOT_FOUND`; no assignment of a
missing role remains.

### BR-rd04 — Deletion is committed in a single transaction and has an unambiguous result

Removing the policies, assignments and the role record must be atomic. Success must return the name
of the deleted role and empty `userErrors` only after the full commit. A failure of any write must
restore the whole role and access; repeating the same durable execution must return the previous
result without deleting again. A new command for an already missing role must return `NOT_FOUND`.

#### SC-rd16 — Failure between policies and the role

The policies are prepared for removal, but deleting the role record fails. The transaction is rolled
back: the role, policies and assignments remain consistent, and no success is returned.

#### SC-rd17 — Repeating a completed deletion

The workflow recovers after the transactional step is committed. It returns the stored role name
without performing repeated deletions and without affecting a new role with a different ID.
