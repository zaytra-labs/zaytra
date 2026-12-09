---
id: "566r"
type: feature
title: "`memberAccessRemove` workflow"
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

### BR-ma01 — Revoking domain access requires an administrative permission and a different initiator

`memberAccessRemove` must require a verified subject with `org.members:admin` in the command's
organization. The initiator must not be the same as the target `userId`: a user cannot revoke their
own org or project access even with the site-admin bypass. The rejection must occur before the
assignment is changed.

#### SC-ma11 — An administrator revokes another member's access

An org admin revokes the project access of another member of their organization. Authorization and
the self-modification ban pass, after which the workflow checks the assignment.

#### SC-ma12 — A project admin revokes their own access

A project admin calls the operation for their own user ID and project domain. The result contains
`success: false`, and their role and access are kept.

### BR-ma02 — Only an existing assignment in the exact domain is revoked

The target user must be a member of the specified organization and have an assignment in the exact
`domain`. The domain must be `org` or `project:<uuid>` of that organization. A missing assignment,
another organization's project or a mismatched tenant must return a safe `NOT_FOUND` for `domain`
without reading or removing access in another scope.

#### SC-ma13 — Access in another project

The user has a role in project A, and the command specifies project B. The operation returns
`NOT_FOUND`; the role and access in project A are kept.

#### SC-ma14 — The project belongs to another organization

The command combines the organizationId of one tenant with the project domain of another tenant. The
workflow does not reveal the other assignment and does not change any organization.

### BR-ma03 — Owner and org-admin protection applies only to the org domain

The owner's organization-level assignment cannot be removed through this workflow. Revoking the
org-role admin must not leave the organization without another admin; the check must be safe under
concurrency. A project role of any level, including the last project admin, may be removed by
another authorized administrator and does not change ownership.

#### SC-ma15 — Attempt to remove the owner's org access

An administrator specifies the owner and the `org` domain. The command is rejected; the admin role
and the owner flag are kept.

#### SC-ma16 — The last project admin is removed

The project has one explicitly assigned admin. Another authorized administrator revokes their
project-domain access; the operation succeeds, and the user's org membership is kept.

#### SC-d8lp — The last org admin keeps access

The target member is the only remaining org admin and is not the owner. An attempt to remove their
assignment in the `org` domain returns a typed conflict; the role, membership and applied
permissions are kept. Two concurrent attempts to revoke different org admins cannot both commit if
together they would leave the organization without an admin.

### BR-ma04 — Removal is limited to one domain and reconciles projections atomically

A successful command must, in a single atomic operation, remove the target assignment and revoke the
corresponding access. Organization membership, the user's roles in other domains and the role
definitions themselves must not change. After the commit, the revoked permissions must no longer
take effect in authorization.

#### SC-ma17 — Access to one of two projects is revoked

The user has roles in project A and project B. After project A is revoked, they lose permissions
only there, keep the project B role and remain a member of the organization.

#### SC-ma18 — Access revocation failure

The assignment is prepared for removal, but revoking the applied access fails. The operation rolls
back both parts, and the previous access remains consistent.

### BR-ma05 — Success and missing access are distinguished

After a full commit, the workflow must return `success: true` and empty `userErrors`. A new command
for a user without an assignment must return `success: false` and `NOT_FOUND`; a replay of an
already completed workflow must return the stored success. An unexpected storage error must not turn
into a successful checkpoint with `INTERNAL_ERROR`.

#### SC-ma19 — Repeating a completed execution

The workflow recovers after a successful transactional step. It returns the previous `success: true`
without trying to remove the already missing record again.

#### SC-ma20 — A new command after revocation

After a completed revocation, a new semantic command arrives for the same domain. It receives
`NOT_FOUND`, does not affect the user's other roles and does not restore the previous access.
