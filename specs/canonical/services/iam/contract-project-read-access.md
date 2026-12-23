---
id: "s4rd"
type: feature
title: "Project read accessibility contract in the Admin API"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/api/graphql-admin/resolvers/index.ts
  - services/iam/src/resolvers/admin/adminReadContext.ts
  - services/iam/src/repositories/models/project.ts
  - services/iam/src/loaders/Loader.ts
  - services/iam/src/repositories/organization/organizationReadiness.ts
  - services/iam/src/resolvers/admin/ProjectQueryResolver.ts
  - services/iam/src/resolvers/admin/projectArguments.ts
  - services/iam/src/resolvers/admin/ProjectResolver.ts
  - services/iam/src/resolvers/admin/ProjectConnectionResolver.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - packages/rbac/src/authorization.ts
  - packages/rbac/src/validators.ts
includes:
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "q7va"
    ref: "[[specs/canonical/services/iam/contract-project-query-context]]"
tags:
  - admin
  - graphql
  - query
  - authorization
  - project
related:
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-r2x6 — Reading a project is limited to the organization of the verified context

The target project must belong to the organization from the verified Admin context. A project or
organization identifier in the arguments must not switch the tenant of the request. A project of
another organization, or a request without a selected organization, must not be in the accessible
set. The check must not reveal the existence or properties of such a project; how an inaccessible
result is represented is defined by the contract of the field that uses it.

If the signed subject does not name the signed user, or the signed project and the selected
organization disagree, both `projects` and `currentProject` must reject the inconsistent context
with `UNAUTHENTICATED`.

Media cleanup may resolve the original organization of a closed project through a service-only
lookup. This grants no project read access.

#### SC-q5n9 — Project of another tenant

An administrator supplies the ID of an existing project in another organization. The selected
organization remains unchanged. The result reveals neither the existence of the project nor its
organization, status or name.

#### SC-j7a5 — Context without a selected organization

The verified Admin context contains no organization. An attempt to read an existing project does not
select an organization via an argument, treats the project as inaccessible and does not read tenant
data, including for an operator.

### BR-b7r4 — Access to a project is determined by the effective read permission

Within the selected organization, a project must be accessible to a subject with the
`project.profile:read` permission in the `project:<projectId>` domain, with the `org.projects:read`
permission in the `org` domain, and to the organization owner. A permission for one project must not
implicitly open another project of the same organization. Without an effective permission the
project must not be in the accessible set, and the check must not reveal its properties or the
reason it is inaccessible.

#### SC-e5b9 — No permission for the project

An existing project belongs to the selected organization, but the subject has no effective read
permission. The project is treated as inaccessible, its properties are not returned and nested
fields are not executed.

#### SC-t2c6 — Permission for only one project

The context grants `project.profile:read` only in the domain of the selected project. That project
is readable, while another project of the same organization does not become accessible without its
own permission or an organization-level permission.

#### SC-u4r6 — Effective organization-level access

The subject has the org.projects:read permission or is the owner of the selected organization with
effective access in it. Any accessible non-deleted project of that organization can be read without
a separate `project.profile:read` entry in its domain.

### BR-h6t1 — An accessible project reflects the canonical non-deleted state

A hold or deletion cutoff on the project or parent must exclude that project immediately. Once the
last restriction clears, a current grant must again allow a read of an otherwise accessible inactive
project.

A successful read must use the current records of a ready, non-deleted organization and a project
whose Media provisioning is complete. The `INACTIVE` status by itself must not exclude the project.
A missing, pending or soft-deleted project must not be in the accessible set and must not be
restored from a signed snapshot or a cross-request cache. An unexpected read error must remain a
GraphQL error and must not be masked as a successful `null`, an empty collection or a default
object.

#### SC-c8u3 — The project was deleted

The Admin context or an argument still refers to a soft-deleted project. The project is not in the
accessible set, is not restored from the snapshot, and the stored fields of the deleted record are
not revealed.

#### SC-p8v4 — Missing and deleted projects are indistinguishable

An administrator with a suitable permission requests a missing project and a soft-deleted project in
turn. Both projects are treated as inaccessible without a distinguishable reason and without
revealing stored properties.

#### SC-m4y7 — Reading an inactive project

A user with an effective permission reads a non-deleted project with status `INACTIVE`. The project
remains accessible and is returned with its global ID and the public status `INACTIVE`.
