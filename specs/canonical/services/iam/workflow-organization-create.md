---
id: "1qeu"
type: feature
title: "`organizationCreate` workflow"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
implementation:
  - services/iam/src/workflows/organization-create/OrganizationCreateWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
tags:
  - workflow
  - dbos
---

## Requirements

### BR-oc01 — Only a verified user can create an organization

`organizationCreate` must take the subject only from the verified workflow context. A command
without an authenticated platform user must return `UNAUTHORIZED`, must not allocate an organization
and must not create external resources. The client must not be able to pass the owner ID,
`grantedBy` or any other trusted subject attribute.

#### SC-oc11 — An authenticated user creates an organization

A verified platform user passes a valid `name` and `displayName`. The workflow uses their ID as the
owner and as the initiator of the role assignment and continues the creation.

#### SC-oc12 — Anonymous creation

A request without a verified user receives `organization: null` and `UNAUTHORIZED`. No state for
this command appears in IAM or Media.

### BR-oc02 — The organization identifier and names are validated before the write

`name` must be a globally unique URL identifier from 3 to 64 characters long, consisting only of
lowercase Latin letters, digits and hyphens; a leading or trailing hyphen is not allowed. The name
must not be reused after the organization is soft-deleted. `displayName`, after surrounding
whitespace is removed, must contain from 1 to 256 characters. The organization ID must be a UUID
allocated by a durable step exactly once for the given execution.

#### SC-oc13 — Valid names

The command contains `name: acme-42` and a non-empty `displayName`. The created organization
receives a stable UUID and the normalized `displayName`.

#### SC-oc14 — Invalid slug

The command contains a space, an uppercase letter or a leading or trailing hyphen in `name`. The
result contains a validation error with the path `name`, and there is no organization, roles or
Media asset group.

#### SC-oc15 — Name already taken

An organization with this `name` already exists. The new command returns `organization: null` and
`ORGANIZATION_CREATE_FAILED` without changing the existing organization and its access.

#### SC-v8jd — Concurrent creation with the same name

Two users create an organization with the same free `name` at the same time. The uniqueness
constraint allows only one complete IAM transaction to commit; the losing execution receives a
conflict and does not create a membership, roles, policies or a Media asset group.

#### SC-x3kn — The name of a deleted organization stays taken

An organization with the requested `name` was soft-deleted. The new command receives the same
conflict as for an active organization; the previous record is not restored, and no new tenant or
Media asset group is created.

### BR-oc03 — The base state of the organization is created atomically

A single transactional operation must create the organization, all current system roles of the `org`
domain, the full set of policies for each system role, the creator's membership with
`isOwner: true`, the assignment of the `admin` system role to the creator and the corresponding
applied Casbin assignment. The `admin` system role must be recorded with `grantedBy` equal to the
verified creator. A partially created organization must not be observable.

#### SC-oc16 — A fully created organization

After a successful commit, the organization contains the `admin` and `member` system roles with
their normative permissions, a single initial owner member and one organization-level `admin`
assignment for that member. The creator's access checks use these policies immediately.

#### SC-oc17 — Failure while creating policies

The organization and roles are prepared inside the transaction, but writing the policies fails. The
whole operation is rolled back: there is no organization, membership, roles, assignments or Casbin
rules.

### BR-oc04 — The Media asset group is a mandatory part of creation

After the IAM state is committed, the workflow must create exactly one asset group in Media with
`ownerType: organization` and `ownerId` equal to the ID of the new organization. Media success must
be confirmed by the absence of `userErrors` and a matching `ownerId`; only after that can the
creation be considered complete.

#### SC-oc18 — Asset group created

The IAM transaction is committed, and Media confirms the asset group for the same organization ID.
The workflow completes the creation and returns the organization.

#### SC-oc19 — Invalid Media response

Media returns an error or an asset group of a different owner. The workflow does not return a
successful payload and does not leave the organization without an asset group belonging to it.
Cleanup may remove only a resource created with the idempotency identity of this workflow and the
expected owner; another owner's asset group from the corrupted response is not changed.

### BR-oc05 — A failed provision compensates the local creation

A transient internal error while creating the Media asset group must be retried by the durable step.
If the mandatory external resource is not created after the allowed retries, or Media finally
rejects the command, the workflow must compensate the IAM transaction: a soft delete of the created
organization and its related applications must make it unavailable. A successful provision must
record the compensation boundary, after which the organization is not deleted by this execution.

#### SC-oc20 — Transient Media failure

The first Media attempts end with `INTERNAL_ERROR`, and a subsequent one creates the asset group.
The retry uses the same organization ID, the local organization is not created again, and the result
is successful.

#### SC-oc21 — Final Media rejection

Media finally does not create the asset group. The compensation makes the local organization and its
applications unavailable, and the execution keeps the original error instead of a successful
business result.

### BR-oc06 — The result and command retries do not create duplicates

A successful payload must contain the fully created organization and an empty `userErrors`. An
expected business error must return `organization: null`. Repeating the same execution must return
the stored result with the same ID and must not create a second organization, a repeated membership,
assignments, policies or a Media asset group. A new semantic command from the same user with another
free `name` must create a separate organization.

#### SC-oc22 — Resuming after the IAM commit

The process stops after the IAM transaction and resumes before the Media provision. It uses the
previous ID, does not duplicate local records and creates one asset group.

#### SC-oc23 — The user creates a second organization

The same user sends a new command with another free `name`. It receives a new ID and does not change
the first organization.
