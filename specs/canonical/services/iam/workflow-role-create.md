---
id: "kbat"
type: feature
title: "`roleCreate` workflow"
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

### BR-rc01 — A custom role is created only with the role management permission

`roleCreate` must require a verified subject with the `org.roles:write` permission in the
organization from the command. The verified workflow tenant must match `organizationId`; missing
authentication, permission or scope match must return a safe denial before the name check and any
write.

#### SC-rc11 — An administrator creates a role

A user with `org.roles:write` creates a custom role in their organization. Authorization passes, and
the workflow continues with role validation.

#### SC-rc12 — A member without permission

A regular member tries to create a role. The payload contains `role: null` and an access denial, and
no role or permissions are created.

### BR-rc02 — The role identity and metadata are validated before the write

`organizationId` must be a UUID, and the domain must be `org` or a provisioned `project:<uuid>` of
that organization. The name must contain from 1 to 64 lowercase Latin letters, digits, hyphens or
underscores. `displayName` must contain from 1 to 128 characters, and `description` at most 512. The
permission list must be non-empty, contain no duplicates and include only registered resources with
the actions `read`, `write` or `admin`. Each resource must be allowed by the unified RBAC registry
for the domain type: an org-only resource is not allowed in a project domain, and a project-only
resource is not allowed in the org domain.

#### SC-rc13 — Invalid role name

The name contains a space or an uppercase letter. The result contains `INVALID_INPUT` for the `name`
field, the role is `null`, and the domain state is not changed.

#### SC-rc14 — Domain of another organization's project

The command specifies a `project:<uuid>` belonging to another organization. The workflow rejects the
command without creating a role and without revealing the other tenant's catalog.

#### SC-t9kf — The permission does not match the domain

The command creates a project role with a registered org-only resource or an org role with a
project-only resource. The payload contains `INVALID_INPUT` for `permissions`; no role or policies
are created.

### BR-rc03 — A role cannot extend the creator's privileges

Every requested permission must be available to the initiator in the same domain with the same or a
higher action level. Having `org.roles:write` must not by itself allow granting a permission the
initiator does not have. The organization owner and the site-admin may use only their documented
bypass rules.

#### SC-rc15 — Privilege escalation attempt

The initiator can manage roles and read `org.profile` but tries to create a role with
`org.members:admin`. The command is rejected before the whole role is written.

### BR-rc04 — The name is unique within the organization and domain

An active role must be unique by `(organizationId, domain, name)`. A matching name in another domain
is allowed. Repeated or concurrent creation of the same name in one domain must return `DUPLICATE`
for the `name` field; at most one command can commit the role and policies.

#### SC-rc16 — The name is already taken

A role with the requested name exists in the domain. The payload contains `role: null` and
`DUPLICATE`, and the existing role and its permissions are not changed.

#### SC-p8lc — Concurrent creation with the same name

Two commands create the same name in the same organization and domain at the same time with
different permissions. Exactly one atomically commits the role and the full set of policies; the
other receives `DUPLICATE` and does not add its permissions to the winning role.

#### SC-rc17 — The same name in two projects

Two project domains of the same organization create the custom role `operator`. Both roles
successfully exist as distinct entities and do not share policies.

### BR-rc05 — A custom role and its policies are committed atomically

A successful command must create a role with `isSystem: false` and the exact tenant, domain, name
and metadata, then store the full requested set of permissions. The role and its access must be a
single atomic operation. The result must return the created role without `userErrors` only after the
full commit.

#### SC-rc18 — Successful custom role creation

A valid command creates a custom role and two permissions. Reading the role returns
`isSystem: false` and both permissions, and authorization of an assigned member applies them in the
target domain.

#### SC-rc19 — Error on the second policy

The role is written, but storing one of the policies fails with an unexpected error. The transaction
removes the role and the first policy together with the checkpoint; no success payload is returned.
