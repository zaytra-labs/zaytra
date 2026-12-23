---
id: "ycgv"
type: feature
title: "`projectUpdate` workflow"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
api:
  - iam.projectUpdate
  - Mutation.projectUpdate
related:
  - "[[specs/canonical/services/audit/contract-security-history]]"
  - "[[specs/canonical/services/iam/contract-deletion-recovery]]"
  - "[[specs/canonical/shared/command-application-recovery]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
implementation:
  - services/iam/src/workflows/CommandEffects.ts
  - services/iam/src/services/emitIamEvent.ts
  - packages/workflow-runtime/src/registry/CommandResults.ts
  - services/iam/src/resolvers/admin/organizationContext.ts
  - services/iam/src/resolvers/admin/projectArguments.ts
  - services/iam/src/resolvers/admin/ProjectMutationResolver.ts
  - services/iam/src/workflows/mutationPolicies.ts
  - services/iam/src/workflows/mutationAuthorization.ts
  - services/iam/src/workflows/project-update/ProjectUpdateWorkflow.ts
  - services/iam/src/workflows/project-update/dto/index.ts
  - services/iam/src/workflows/project-update/scripts/ProjectUpdateScript.ts
  - services/iam/src/services/project/projectLifecycleEvents.ts
  - services/iam/src/authorization/operationAccess.ts
  - services/iam/src/repositories/authorization/AuthorizationStateReader.ts
  - services/iam/src/repositories/authorization/lockAuthorizationFacts.ts
  - services/iam/src/services/commandAuthorization.ts
includes:
  - spec: "rbac"
    ref: "[[specs/canonical/services/iam/contract-rbac]]"
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - workflow
  - dbos
  - project
  - aggregate-update
---

## Requirements

### BR-q4d8 — Identity changes require access to the selected project

The organization and project must both admit the edit. A hold on either target must deny a new
write. An earlier committed update must still complete its publication.

The verified actor must have `project.profile:write` for the selected project. The command, workflow
context, project ID and owning organization must agree. IAM must serialize updates and deletions for
the same project and check its current state before writing.

#### SC-m7h2 — No permission for the project profile

A reader attempts to edit an accessible project. No identity field changes and no event is sent.

#### SC-v5c9 — Project of another organization

An administrator passes the ID of another organization's project. The result is `NOT_FOUND` before a
workflow is enqueued. The owner can still update it in its own queue partition.

### BR-a2k6 — Only a complete identity replacement is accepted

`operations` must contain one `identity` object with both `name` and `displayName`.

#### SC-r8p3 — Missing identity

The client submits an empty operations object. GraphQL validation rejects the mutation.

#### SC-y1f7 — Unsupported operation

A request includes a contact, brand, language or defaults operation. Schema validation rejects the
request and nothing changes.

### BR-n9t4 — Updates are atomic

IAM must validate the entire replacement and the current non-deleted parent and project before
writing. The project must have completed Media provisioning. If the operation fails, the name,
display name and modification time must remain intact. A rename must preserve the project ID, roles
and assignments.

#### SC-b6w2 — Project not found

The project is deleted while the command is waiting. The update cannot restore the record and does
not emit an event.

#### SC-k3x8 — Invalid replacement

A valid new name and an invalid display name are submitted together. Neither field changes.

#### SC-pc11 — Renaming preserves project access

An authorized actor replaces the identity of the selected project. The project keeps its original
ID. The same assignments in that domain still confer the same permissions under the new name.

### BR-e7m5 — Updated fields follow the creation constraints

The slug must have 3 to 63 lowercase ASCII letters or digits with optional single hyphens between
groups. The display name must have 1 to 255 characters after trimming.

#### SC-d4q9 — Normalization of string fields

A valid replacement includes surrounding spaces in the display name. IAM stores the trimmed value
and returns it to the caller.

### BR-p3s6 — The slug stays globally unique

An update must reserve the target slug across all non-deleted projects. A conflict at any point must
yield `DUPLICATE_VALUE` on `operations.identity.name` without identifying the conflicting row. The
stored conflict result must survive workflow recovery without a failed infrastructure step.

#### SC-h9a4 — Another project owns the slug

The request tries to take another organization's reserved name and change the display name. The
operation returns a conflict and leaves the original identity unchanged.

#### SC-f6v2 — Keeping the current slug

A user edits only the display name and submits the current slug. The change succeeds.

#### SC-e6t8 — Concurrent claims

Two projects simultaneously claim a free name. One wins and the other keeps both previous names.

### BR-x7n3 — Operation results represent actual changes

The result must contain one `IDENTITY_UPDATE` with its applied flag, entity ID on success and any
errors. An equal normalized pair must leave the timestamp, audit and event stream unchanged.

#### SC-s9c5 — Fully idempotent update

The caller submits both stored names. The project is returned, the operation has `applied: false`,
and the timestamp and timeline remain unchanged.

### BR-m2q8 — Audit records only changed fields

The audit must include only modified identity paths. Old and new display name values must be
omitted. A changed slug may be visible.

A rejected update or an update with no changed fields must leave the audit application sequence
untouched.

#### SC-f8z3 — Sanitization of sensitive fields

A user changes just the display name. The single audit operation marks both values omitted and has
no slug change.

### BR-h5v9 — A committed change produces a single event

IAM must publish `projectUpdated` after a successful change and must preserve local state if
publication requires recovery.

#### SC-y4r7 — One event for several changes

A user changes both names. The updated project receives one event with both paths.

#### SC-p7a2 — Failure before publishing

The worker stops after commit. Recovery resumes publication and the project is updated only once. If
the organization closes before recovery, the original change still produces its single update event
and the project stays closed.

### BR-d3g6 — Repeated commands reuse the original result

For a verified repeat of the same project update, the broker must preserve the original outcome
under BR-rb06 even if the initiator has since lost write permission. A fresh command requires
current authority.

The command identity must include the verified organization, actor, project, operation, normalized
input and trusted five-second window. An equivalent retry must return the original result.

#### SC-t1m4 — Repeating an update in one window

Two equivalent requests in the same window return the same applied flag and generate a single change
and audit record.
