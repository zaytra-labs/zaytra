---
id: "2bqh"
type: feature
title: "`assignRole` workflow"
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

### BR-ar01 — Assigning a role requires permission to manage projects

`assignRole` must require a verified subject with the `org.projects:write` permission in the
command's `organizationId`. The tenant and subject must be taken from the verified workflow context,
not from the `userId` field, which denotes the role recipient. Missing authorization or an
organization mismatch must end the command before assignments are changed.

#### SC-ar11 — An administrator assigns a project role

An organization administrator assigns one of its members a role in a project domain belonging to the
organization. The check passes, after which the assignment is applied.

#### SC-ar12 — The recipient is used as a false subject

A user without `org.projects:write` passes an administrator's identifier in `userId`. Authorization
is still performed for the calling user, and no assignment is created.

### BR-ar02 — The role and the recipient belong to the same tenant scope

The target role must exist under the given `roleName` in the exact `organizationId` and `domain`,
and the recipient must be a member of that organization. The project domain must belong to the same
organization. A role with the same name from another domain or tenant must not be found or assigned.

#### SC-ar13 — The role is missing in the target domain

The command specifies the name of an existing role but a different domain. The result reports that
the role was not found in the target domain; no assignment or effective access is created.

#### SC-ar14 — The recipient is not a member of the organization

The role exists, but `userId` is not a member of the organization. The command is rejected without
creating a hidden membership or assignment.

### BR-ar03 — A user can have exactly one role in a domain

If the user has no assignment in the domain, `assignRole` must create one. Repeating the assignment
of the same role must be a successful no-op. An existing assignment of a different role must return
a conflict and require `memberRoleChange`, rather than adding a second role or implicitly replacing
the current one.

#### SC-ar15 — First assignment

The member does not yet have a role in the project domain. After the command, there is one
assignment of the requested role.

#### SC-ar16 — Conflict with the current role

The member already has the `viewer` role, and the command tries to assign `manager` via
`assignRole`. `viewer` is kept, no new access appears, and the result reports a conflict.

#### SC-q6ft — The current role is assigned again

The member already has the requested role in the exact domain. The command ends as a successful
no-op, keeps the previous `grantedAt` and `grantedBy`, does not create a second assignment and does
not repeat the Casbin write.

### BR-v9km — The initiator cannot assign a stronger role

Every effective permission of the target role must be available to the initiator in the same
organization and domain with the same or a higher action level. The `org.projects:write` permission
by itself must not allow assigning `admin` or any other resource the initiator does not have. The
current organization owner and the site-admin may use only the documented bypass rules. The check
must be performed against the live policy set before the assignment is changed.

#### SC-v9km — A project manager does not assign project admin

The initiator can manage the project but lacks one of the permissions of the `admin` role. An
attempt to assign this role to another member returns `FORBIDDEN`; the recipient's previous
assignment and the Casbin state are not changed.

#### SC-a2wr — The owner assigns an allowed system role

The current organization owner assigns a member a system project role in a domain belonging to the
tenant. The documented owner bypass satisfies every permission, and the assignment passes the
remaining checks without weakening the tenant scope.

### BR-ar04 — The assignment and effective access are reconciled atomically

A successful command must, in a single atomic operation, create the role assignment and make it
applicable in access checks for the same organization, user, role and domain. `grantedBy` must
reflect the verified initiator. The result must not be successful if membership reads and
authorization observe different roles.

#### SC-ar17 — Failure while applying access

The assignment is prepared, but making it applicable for authorization fails. The operation rolls
back both parts, the user does not gain access, and the workflow remains retryable.

### BR-ar05 — Repeating the command keeps a single result

A duplicate of the same semantic command or a replay of a completed step must return the previous
result without a second assignment. Validation and domain rejections must return `success: false`
with a safe reason; an unexpected write error must escape the step and must not be recorded as a
successful domain rejection.

#### SC-ar18 — Repeating a successful assignment

The same command is delivered twice with the same idempotency identity. Both callers receive
`success: true`, and membership and authorization observe one assignment.

#### SC-ar19 — Transient database error

The storage is unavailable on the first attempt. The workflow does not return `success: false` as a
completed checkpoint; a retry after recovery creates one consistent assignment.
