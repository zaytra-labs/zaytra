---
id: "5wv5"
type: feature
title: "System catalogs during organization and project creation"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
  - "[[specs/canonical/services/iam/workflow-organization-delete]]"
implementation:
  - services/iam/src/authorization/organizationRole.ts
  - services/iam/src/authorization/organizationTransitions.ts
  - services/iam/src/repositories/organization/MembershipRepository.ts
  - services/iam/src/repositories/organization/RoleRepository.ts
  - services/iam/src/workflows/organization-create/scripts/OrganizationCreateScript.ts
  - services/iam/src/workflows/project-create/scripts/ProjectCreateScript.ts
  - services/iam/src/repositories/organization/OrganizationRepository.ts
  - services/iam/src/casbin/systemRoleGrants.ts
---

## Requirements

### BR-cr03 — Roles and policies are created as a single system state

Even a pending project must have a ready organization when installing its catalog. Only organization
initialization may install a catalog under a pending organization.

Organization and project creation must install the full registry catalog for the new domain and the
creator's administrator assignment in the same transaction. Clients must not supply catalog grants
or provision a catalog in an existing domain.

#### SC-cr14 — A full project catalog is created

A project creator receives the system administrator assignment. The new project contains exactly the
registered system roles with their declared grants. The organization catalog and assignments are
unchanged.

#### SC-cr15 — Failure on the second role

A conflict while writing the second role rolls back all roles and the creator assignment.

### BR-cr04 — Repeating provision cannot duplicate or overwrite system roles

The initial catalog may be created while the parent is pending. Late delivery must not reopen a
closed parent or recreate its catalog.

Replaying the creation command must preserve the original roles, grants and assignment IDs.

#### SC-cr16 — Repeat after a confirmed creation

The same creation command finishes twice. The original domain still has exactly one catalog and one
administrator assignment for its creator.
