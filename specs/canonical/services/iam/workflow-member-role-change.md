---
id: "3mt8"
type: feature
title: "`memberRoleChange` workflow"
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

### BR-mc01 — Changing a role requires permission to manage members and a different initiator

`memberRoleChange` must require a verified subject with `org.members:write` in the command's
organization. The verified actor must not be the same as the target `userId`: a user cannot promote,
demote or reassign their own role in either `org` or a project domain, including the site-admin. The
rejection must happen before the details of the target role are read.

#### SC-mc11 — An administrator changes another member's role

An org admin changes the project role of another user in their organization. Authorization and the
self-modification ban pass, after which the workflow checks the target and the role.

#### SC-mc12 — Self-promotion

A project manager with management access tries to change their own role to `admin`. The payload
contains `member: null` and a safe self-modification error; the assignment stays `manager`.

### BR-mc02 — The owner's role and the last org admin are protected

The organization owner must not change their organization-level role through this workflow;
ownership and the owner's role are changed only by a separate ownership transfer. Changing the org
role of the only admin to a role with fewer privileges must not be allowed. The last-admin check
must be safe under concurrency. The owner concept and last-admin protection do not apply to the
project domain.

#### SC-mc13 — Attempt to demote the owner

Another administrator changes the owner's org role from `admin` to `member`. The workflow returns
`CANNOT_CHANGE_OWNER_ROLE`; ownership and the role stay the same.

#### SC-mc14 — Demoting the last org admin

A non-owner is the only remaining org admin. An attempt to assign them `member` is rejected so that
the organization keeps an admin.

#### SC-mc15 — Demoting the only project admin

Another authorized administrator assigns `viewer` to the only project admin. The command is allowed,
since the organization owner and org admins keep administrative access to the project.

### BR-mc03 — The current and target roles must belong to the same domain and tenant

The target user must be a member of the specified organization and have exactly one existing
assignment in `domain`. The new role must exist by name in the same organization and domain. A
missing current assignment must return `MEMBER_NOT_FOUND`, a missing target role `ROLE_NOT_FOUND`; a
role with the same name from another tenant or domain must not be used.

#### SC-mc16 — The target role is in another project

The `manager` role exists in another project domain but is missing in the command's domain. The
payload contains `ROLE_NOT_FOUND`; the previous assignment and access are not changed.

#### SC-mc17 — The user has no access to the domain

The user is a member of the organization but has no role in the selected project. The command
returns `MEMBER_NOT_FOUND` and does not create a new assignment; a separate assignment or invitation
operation is used for first-time access.

### BR-mc04 — The change atomically replaces the single assignment

The workflow must, in a single atomic operation, replace the existing assignment and the applied
access for the same organization, user and domain. The user's roles in other domains and their
organization membership must not change. Assigning the already current role must end as a successful
no-op without changing `grantedAt` and without a duplicate assignment.

#### SC-mc18 — Viewer promoted to manager

After the commit, the project domain has one `manager` assignment, the `viewer` access is gone, and
the new permissions apply immediately. The user's org role is not changed.

#### SC-mc19 — Failure between revoking and applying access

The previous access is prepared for revocation, but applying the new one fails. The whole operation
is rolled back; the user keeps the previous role and the previous access.

#### SC-f6js — The current role is selected again

The new role matches the current role of another member. The command returns a successful no-op,
keeps the previous `grantedAt` and `grantedBy`, does not rewrite the Casbin binding and does not
create an access change event.

### BR-y5ne — The new role cannot exceed the initiator's privileges

Every effective permission of the new role must be available to the initiator in the same
organization and domain with the same or a higher action level. `org.members:write` must not by
itself allow promoting another user to org admin or project admin. The organization owner and the
site-admin may use only the documented bypass rules. The check must take the live policies into
account before the current assignment is revoked.

#### SC-y5ne — A member manager does not promote another user to admin

The initiator can change members' roles but lacks one of the permissions of the `admin` role. An
attempt to promote another user returns `FORBIDDEN`; the target's current role, `grantedAt` and
applied access are kept.

### BR-mc05 — The payload reflects the final assignment

Success must return the member with the exact `userId`, `organizationId`, `domain` and the new role
name, and empty `userErrors`. Any invariant violation must return `member: null` without changing
access. An unexpected database error must escape the durable step, and repeating the same execution
must return the single stored result.

#### SC-mc20 — Successful response after the commit

The assignment and applied access are committed. The payload returns the new role, and an immediate
authorization check observes exactly its permissions.
