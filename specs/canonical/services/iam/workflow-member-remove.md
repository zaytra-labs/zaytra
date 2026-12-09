---
id: "vf14"
type: feature
title: "`memberRemove` workflow"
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

### BR-mr01 — Fully removing a member requires an administrative permission

`memberRemove` must require a verified subject with `org.members:admin` in the command's
`organizationId`. The workflow tenant and the membership organization must match. A user with
`org.members:write`, a project admin or a member of another organization must not remove a member or
revoke their roles.

#### SC-mr11 — An org admin removes a member

An administrator with `org.members:admin` selects another member of their organization.
Authorization passes, and the workflow continues with the protected role checks.

#### SC-mr12 — Insufficient permission

The user can invite members but does not have `org.members:admin`. The command returns `FORBIDDEN`;
the target membership and access remain.

### BR-mr02 — The owner and the initiator themselves are protected from removal

The initiator must not remove their own membership with this command, regardless of role or the
site-admin bypass. A member with `isOwner: true` cannot be removed by another administrator or by
the owner; a separate ownership transfer must first complete successfully. A violation must return a
typed error, including `CANNOT_REMOVE_OWNER` for the owner, before any roles are removed.

#### SC-mr13 — The owner tries to remove themselves

The organization owner calls `memberRemove` for their own user ID. The payload contains
`removedMemberId: null`; the owner's membership and admin role are kept.

#### SC-mr14 — Another administrator removes the owner

An administrator specifies the owner as the target. The command returns `CANNOT_REMOVE_OWNER`; the
ownership, membership and all of the owner's assignments are not changed.

### BR-mr03 — The organization must keep at least one admin

Removing a member with the `admin` org role is allowed only if another admin remains in the
organization-level domain after the operation. The check and removal must be protected against
concurrent races. The restriction does not apply to the project domain: all project admins may be
removed, since owner and org-admin access is determined by the organization-level policy.

#### SC-mr15 — Attempt to remove the last org admin

The target member is the only org admin. The command is rejected before membership and roles are
removed, even if they are not marked as the owner.

#### SC-mr16 — One of two org admins is removed

The organization has two org admins, neither of whom is a self-modification target. An authorized
administrator removes the second one; one admin remains, and the operation completes successfully.

#### SC-mr17 — The last project admin is removed

The target member is the only admin of one project but a regular member at the organization level.
Full removal is allowed; no special project-level last-admin guarantees are created.

### BR-mr04 — Full removal revokes access in all domains of the organization

A successful command must remove the organization membership and all of the user's assignments in
`org` and in every project domain of that organization. The user's roles, memberships and
permissions in other organizations must not be affected. After the commit, the previous permissions
must no longer take effect in authorization.

#### SC-mr18 — The member had access to several projects

The user has an org role and roles in two projects of the same organization. After removal, they
disappear from the organization and project membership lists and fail checks in these domains, but
their access in another organization is kept.

### BR-mr05 — Membership and all access projections are removed atomically

Checking the protected invariants and removing the membership, the assignments and the effective
access must be a single atomic operation. Success must return the ID of the removed user and empty
`userErrors`. A missing member must return `NOT_FOUND`; a write error must roll everything back and
must not return a partial success. Repeating a completed workflow must return the stored result.

#### SC-mr19 — Failure while revoking a project role

The org role is already prepared for removal, but revoking one project access fails. The operation
is rolled back: the membership and all previous access are restored consistently.

#### SC-mr20 — Member not found

The target organization has no membership for the specified user. The payload contains
`removedMemberId: null` and `NOT_FOUND`; the user's roles in other organizations are not read or
changed.

#### SC-h4vz — Resuming after full removal

The workflow stops after the removal of the membership and all assignments is committed. Resuming
returns the previous `removedMemberId` and does not interpret the already missing member as a new
`NOT_FOUND`; a new semantic command for the same user receives `NOT_FOUND`.
