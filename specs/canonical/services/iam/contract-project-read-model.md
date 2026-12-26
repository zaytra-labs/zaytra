---
id: "m8kp"
type: feature
title: "`Project` read model contract in the Admin API"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Project
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
implementation:
  - packages/rbac/src/metrics.ts
  - services/iam/src/workflows/project-create/scripts/ProjectProvisioningScripts.ts
  - services/iam/src/resolvers/admin/projectArguments.ts
  - services/iam/src/authorization/authorizationSnapshot.ts
  - services/iam/src/repositories/organization/organizationReadiness.ts
  - services/iam/src/repositories/models/project.ts
  - services/iam/src/repositories/project/ProjectRepository.ts
  - services/iam/src/cache/queries.ts
  - services/iam/src/api/http/admin-context/AdminContextResolver.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
tags:
  - admin
  - graphql
  - query
  - project
  - read-model
---

## Requirements

### BR-a9g4 — Project exposes its canonical identity and status

IAM must own each project and its immutable organization identity. Admin reads must return the
global Project ID, stored slug `name`, trimmed `displayName`, `ACTIVE` or `INACTIVE` status and
`createdAt` and `updatedAt` as DateTime values. The deletion timestamp must remain private. Project
must not expose contact, address, branding, localization, time zone or external system fields.

After project closure IAM must retain the organization binding for delayed Media cleanup and
audit delivery. The historical lookup returns only the organization ID.

#### SC-y6b3 — Reading an existing project

An administrator selects a project. Its ID decodes as Project, both names and the public status
match the stored row, and both timestamps are present.

### BR-d6s2 — Organization and membership use the same project identity

IAM must resolve `organization` to the owning organization under its own access policy and
`membership` to the domain `project:<projectId>` of that organization. The domain must use the
internal ID of the returned project. An assignment alone must never establish a project.

#### SC-r5c1 — Organization and membership references

The owner reads both relations. The organization ID identifies the parent and the membership domain
contains exactly the internal ID of the selected project.

### BR-k7n4 — All read paths use current data

An earlier cached user or membership must not keep a project visible after revocation in a later
request.

Queries, mutation payloads and Federation lookups must load current state under the verified
organization and effective permission. A rename must invalidate both name lookups, including cached
misses. Creation and deletion must also invalidate the organization list and affected access.
Internal lookups by name or by ID must return the ID, organization ID, slug and display name of a
ready, non-deleted project in a live organization. Both active and inactive projects are visible by
default once Media provisioning is confirmed. A lookup by ID must match the supplied organization.
When caching is enabled, a successful lookup by name must report both the name and project ID
dependencies. A lookup by ID must report the canonical ID dependency even for a missing project. An
active-only lookup must still check the current status before returning a project. A cached project
lookup must never replace live authorization of the Admin request.

#### SC-w3e8 — A project on different read paths

An administrator reads the list, renames a project and opens its new URL. The list and the selected
project show the new name with the original ID. The old name no longer selects it.

#### SC-ik3p — Cache dependencies on a project lookup

IAM resolves a project by name on consecutive Admin requests. A hit on the project lookup reports
the same name and project ID dependencies as a miss. IAM checks the grant on both requests and marks
the Admin context uncacheable. A separate lookup by ID returns no project while creation is pending
and reports the ID dependency so that confirmation invalidates the miss.

#### SC-pj9t — Foreign project lookup

A caller provides a real project ID with a different organization. IAM returns no project and
Notifications cannot render or enqueue a message with it.

### BR-t9b3 — Name reuse preserves identity isolation

A new project using a released name must have a fresh ID, access domain and Media owner. A request
carrying an older signed identity must never resolve to the replacement by name.

#### SC-k4y7 — Independent projects

A deleted project and its replacement share a slug. Loading the old ID yields no project, and the
new one has its own assignments and no files inherited from the earlier owner.

### BR-v6s4 — Identity reads are coherent

A single project read must return both names from a single stored version.

#### SC-v6s4 — Concurrent identity update

An administrator replaces both names while another user reads the project. The reader receives
either complete pair of names.
