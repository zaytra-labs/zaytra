---
id: "5wv5"
type: feature
title: "`createRoles` workflow"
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

### BR-cr01 — Creating the system role catalog requires project management

`createRoles` must require a verified subject with the `org.projects:write` permission in the
organization from the input. The verified tenant scope of the workflow must match `organizationId`;
`userId` must match the verified subject and be used only as the stable identity of the provision
initiator. A client-supplied `userId` must not substitute the authorization subject. A missing
context, permission, subject match or scope must end the execution before roles are read or written.

#### SC-cr11 — Permitted catalog provision

An organization administrator starts role creation for a project domain belonging to the
organization. The `org.projects:write` check passes, after which the workflow proceeds to create the
catalog.

#### SC-cr12 — Another organization in the input

The authorization context belongs to one organization, and the command's `organizationId` to
another. The execution returns a safe access denial; the roles and policies of both organizations
are not changed.

#### SC-k7xp — Another user's userId does not substitute the initiator

An initiator with `org.projects:write` passes the `userId` of another administrator. The workflow
returns `FORBIDDEN` before reading the catalog and does not use the other identity to bypass the
permission check or audit attributes.

### BR-cr02 — The input describes a non-empty and consistent catalog

The organization must be given as a UUID, `userId` and `domain` as non-empty values, and `roles` as
a non-empty list. Each role must have a name unique within the command, a non-empty `displayName`
and a list of permissions; each permission must contain a registered resource and the action `read`,
`write` or `admin`. The resource must be allowed by the unified RBAC registry for the target domain
type: a project-only resource is not allowed in `org`, and an org-only resource is not allowed in
`project:<uuid>`. The same `(resource, action)` must not repeat within a role, and a single domain
must not mix roles of different projects or organizations.

#### SC-cr13 — An invalid catalog is rejected as a whole

The command contains two roles with the same name or a permission without a resource. The result
reports a validation error, and none of the roles or policies from the command appear.

#### SC-w3hc — The resource is incompatible with the domain

A project-domain catalog contains a permission for a resource registered only in `org`. The whole
command is rejected before the first role is written; valid elements of the same catalog are not
applied either.

### BR-f2dz — The system catalog does not extend the initiator's privileges

Every permission of every role being created must be available to the verified initiator in the same
domain with the same or a higher action level. `org.projects:write` by itself does not allow
creating a system role with an arbitrary `admin` permission. The organization owner and the
site-admin may use only the documented bypass rules. The check of the whole catalog must complete
before the first write.

#### SC-f2dz — The catalog contains an unavailable admin permission

The initiator can create a project catalog but lacks one of the provided `admin` permissions. The
workflow rejects the whole catalog with `FORBIDDEN`; neither system roles nor policies are created.

### BR-cr03 — Roles and policies are created as a single system state

For each configuration, the workflow must create a system role with the given `name`, `displayName`
and `description` in the exact `organizationId` and `domain`, then store all its permissions in the
same access scope. All roles and rules of one command must be committed atomically; a partial
catalog must not be observable. The action hierarchy must mean that `admin` includes `write` and
`read`, and `write` includes `read`.

#### SC-cr14 — A full project catalog is created

The command defines the roles `admin`, `manager` and `viewer` for one project domain. After success,
all three roles are marked as system roles, each has the exact set of policies, and the permissions
are not available in another domain.

#### SC-cr15 — Failure on the second role

Storing the policy of the second role fails with an unexpected error. The transaction rolls back the
first and second roles together with their policies; the workflow does not return `success: true`.

### BR-cr04 — Repeating the provision does not create duplicates and does not accept a conflict

A repeat with the same tenant, domain and the same catalog description must end with a successful
idempotent result without repeated roles and policies. An already existing system role may be reused
only if its metadata and permissions match. A custom role, a role of another tenant, or a role with
the same name and an incompatible contract must lead to an explicit conflict without overwriting.

#### SC-cr16 — Repeat after a confirmed creation

An identical command is run again after full success. The domain still has one role with each name
and one rule for each permission.

#### SC-cr17 — The name is taken by a custom role

A custom role with a name from the system catalog already exists in the target domain. The workflow
reports a conflict, does not turn it into a system role and does not add system permissions to it.

### BR-cr05 — Success means the whole catalog is ready

The result `success: true` must be returned only after all roles and policies are committed. A
validation or access error must be returned as a safe domain result; an unexpected storage error
must end the durable step with an exception and must not be masked by a successful checkpoint.

#### SC-cr18 — Full successful result

All roles and policies are committed. The workflow returns `success: true`, and subsequent
authorization in the target domain uses the created catalog.

#### SC-cr19 — Infrastructure error

The database is unavailable during the write. The workflow ends with an operational error, does not
return a successful result and can safely retry the same command.
