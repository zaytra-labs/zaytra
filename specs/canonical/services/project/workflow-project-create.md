---
id: "2z6h"
type: feature
title: "`projectCreate` workflow"
status: draft
service: project
owners:
  - project
parent: "[[specs/canonical/services/project/index]]"
depends_on:
  - "[[specs/canonical/services/events/workflow-emit]]"
api:
  - ProjectMutation.projectCreate
implementation:
  - services/project/src/workflows/project-create/ProjectCreateWorkflow.ts
includes:
  - spec: "5085"
    ref: "[[specs/canonical/shared/durable-workflow]]"
  - spec: "t9b6"
    ref: "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - workflow
  - dbos
  - project
  - provisioning
---

## Requirements

### BR-b3u7 — The public command checks the organization and authentication before the workflow

The API must accept `organizationId` only as a valid global ID of an Organization entity and must
require a verified user. A corrupted ID or a global ID of another type must return `INVALID_ID` for
`input.organizationId`, and a missing user must return `UNAUTHENTICATED`. Such errors must not start
the workflow, read name availability, generate a `projectId` or call IAM, Media and Events.

#### SC-r2d8 — Invalid organization ID

The command contains a corrupted global ID or the ID of an entity of another type. The payload
contains `project: null` and `INVALID_ID` at the path `input.organizationId`; there are no local
records, provisioned resources or events.

#### SC-k9f4 — Unauthenticated command

A request without a verified user passes a valid project profile. The payload contains
`project: null` and `UNAUTHENTICATED`, and neither the workflow nor external dependencies are
started.

### BR-c7m2 — Creating a project is allowed only in an accessible organization

`projectCreate` must require an authenticated user with the `write` permission on the `org.projects`
resource of the target organization. The organization identifier from the command must determine the
tenant scope of the entire operation, including the project record, the provisioning of dependencies
and the events. Missing authentication, permission or an accessible organization must not create a
project or any external side effect.

#### SC-a4k7 — User without permission

An authenticated user calls `projectCreate` for an organization in which they do not have the
`org.projects:write` permission. The operation is rejected, `project` is absent, and no project,
access or Media asset group is created.

#### SC-f1q8 — Inaccessible organization

The user passes the identifier of a nonexistent, deleted or inaccessible organization. The operation
is rejected with a safe access or resource-not-found error, does not reveal the existence of the
organization and does not create a project, membership, roles, a Media asset group or events.

#### SC-y8p2 — Inconsistent tenant context

The input command, the stored workflow context and the authorization context contain different
`organizationId` values or different actor identifiers. Execution is rejected before the first write
and external call; none of the contexts can be used to implicitly change the tenant scope or the
subject of the operation.

### BR-p4v8 — Input data is validated before the first write

The project name must contain 3 to 63 characters and consist of lowercase Latin letters, digits and
single hyphens between non-empty segments. `displayName` must contain 1 to 255 characters. The
`locales` list must be non-empty, contain only supported locale codes and contain no duplicates; its
first element becomes the default locale. `status` must be `ACTIVE` or `INACTIVE`, `timezone` must
be a valid IANA identifier, and `email` must be a valid email address. All detected errors must be
returned as safe `userErrors` with a machine code and a field path where a path applies. An invalid
command must not change state or publish events.

#### SC-e8n2 — Creation with the minimal valid input

The user passes valid `organizationId`, `name`, `displayName` and one locale code without setting
the optional fields. Validation completes without `userErrors`, after which creation continues.

#### SC-q5w9 — Rejection of an invalid profile

The command contains an invalid name, an empty `displayName`, an empty or duplicated locale list, an
unsupported status, timezone or an invalid email. The operation returns an error for the
corresponding field, `project` remains `null`, and a project with the passed name does not become
readable.

### BR-n6q3 — An active project name is globally unique

The name must be unique among all non-deleted projects regardless of organization. If the name is
already taken, `projectCreate` must return `DUPLICATE_VALUE` for the `input.name` field without
creating a second record, provisioning dependencies or publishing events. Concurrent commands with
the same name must not create more than one active project; an infrastructure write conflict must
not be committed as a successful result.

#### SC-r7c3 — Repeating a taken name

After a project has been created, another command tries to create a project with the same name. The
result contains `DUPLICATE_VALUE`, `project` is `null`, and exactly one project with this name
exists among the readable projects.

#### SC-h2v6 — Concurrent claim of a name

Two commands from different organizations simultaneously create projects with the same name. Exactly
one command creates the project and performs provisioning and event publishing; the second receives
`DUPLICATE_VALUE` for `input.name`. The second command creates no dependencies and does not return
an infrastructure error as a successful result.

### BR-t8k5 — The initial project state is committed atomically

Creation must save the project and all passed active locales in one local transaction. The project
receives a new identifier, belongs to the target organization and stores the passed `name`,
`displayName`, `email`, `status` and `timezone`. The first locale becomes `defaultLocale`, and all
passed locales become active. For missing optional values, `ACTIVE` and `UTC` are applied. A write
error must not leave a project or part of its locales behind.

#### SC-u2m6 — Full initial profile

The user creates a project with all valid fields and several locales. The saved project has a new
typed ID and the passed profile; all locales are active, and the first locale is the default locale.

#### SC-d9p4 — Server-side defaults

The user does not set status and timezone. The created project has status `ACTIVE` and timezone
`UTC`.

### BR-q7d4 — A write error leaves no partial local result

If inserting the project or any active locale fails with an unexpected error, the local transaction
must be fully rolled back together with the workflow checkpoint. A state with a project without the
full set of locales, with locales without a project, or with a reused project identifier is not
allowed. Such an error must not be converted into `userErrors` or start provisioning and event
publishing.

#### SC-r4m8 — Failure while saving a locale

During the local save transaction, one of the locales cannot be written. After the failed execution
ends, there is no project, no locales of it, no provisioned resources and no events; a retry with
the same input data can start a new execution.

### BR-w2f9 — The project is returned only after mandatory provisioning

After local creation, `projectCreate` must start provisioning for the same project and organization.
Before a successful result, the system catalog of project roles, the membership of the creating user
and a project-owned Media asset group must exist. The creation result must not present the project
as ready before all these actions are complete.

#### SC-f3h8 — Provisioning access and Media

A successful creation completes after the membership domain `project:<projectId>` appears, the
creating user is assigned the system role `admin`, the catalog of system roles `admin`, `manager`
and `viewer` exists and a project-owned Media asset group is created. The user can immediately read
the membership and create a file in the scope of the new project; the `manager` and `viewer` roles
are not implicitly assigned to them.

### BR-e6k3 — Provisioning runs with a fixed set of dependencies

Provisioning of a new project must sequentially create the project system roles, the membership of
the creating user and a project-owned Media asset group in the tenant scope of the command. Each
call must use the same `projectId`, `organizationId` and actor; the absence of any mandatory
resource makes provisioning unsuccessful and prohibits proceeding to event publishing.

#### SC-b5n7 — Access creation error

IAM does not create the system roles or the membership. No Media asset group is created, the project
is not considered ready, no events are published, and the workflow starts the defined compensation
of the local record.

#### SC-v9c4 — Media asset group creation error

IAM successfully created the roles and the membership, but Media did not create the asset group.
First the created IAM dependencies are removed, then the local project record is compensated. After
successful compensation, the project, membership, roles and Media asset group are not readable.

### BR-z5p1 — Provisioning safely continues from a partially reached state

Each IAM and Media provisioning step must be idempotent for the same `organizationId`, `projectId`,
actor and system role catalog. An already existing valid role, policy, creator assignment or
project-owned asset group must be reused without a duplicate. An existing resource with an
inconsistent tenant, owner, actor or system contract must end provisioning with an error and must
not be accepted as success.

#### SC-e6v8 — Retry after partial IAM provisioning

A previous attempt created some of the system roles and policies but did not complete provisioning.
A retry with the same context completes the missing roles, policies and the `admin` assignment; each
logical link exists in a single instance, and Media is called only after IAM is fully confirmed.

#### SC-a9m3 — Retry with an existing Media asset group

A project-owned asset group already exists for the same `projectId`. Media returns it as the reached
state, the workflow does not create a second group and continues with event publishing after
verifying the owner.

#### SC-h7q2 — Ambiguous Media provisioning result

Media created the asset group, but the response was lost or contains an inconsistent owner. The
workflow does not declare the project ready: it rechecks or compensates the possible effect, then
cleans up the confirmed dependencies and the local Project in reverse order without deleting
resources of another owner.

### BR-h5r7 — Failed provisioning compensates the creation

If mandatory provisioning fails, its already completed compensable actions must be undone, and the
local project record must be deleted only after provisioning compensation succeeds. The operation
must not return a clean success or a usable project. If the provisioning compensation itself did not
complete, execution must end with an error requiring intervention and must not report a successful
compensation.

#### SC-k6v5 — Provisioning error with successful compensation

Provisioning of a new project fails after local creation and successfully undoes the previously
completed actions. `projectCreate` deletes the local project, ends the command with an error and
leaves no readable project, membership or Media asset group.

#### SC-x4j2 — Provisioning compensation error

Provisioning fails and reports that compensation is not complete. `projectCreate` does not return a
successful payload and ends the durable execution with an explicit error, preserving the ability to
diagnose and continue intervention instead of declaring a consistent state.

#### SC-p3s9 — Local record compensation error

Provisioning and its compensation completed, but deleting the local project record failed. The
workflow ends with an explicit operational error, does not publish a successful payload and keeps
the project and tenant identifiers for intervention. A repeated automatic compensation must not
create new roles, membership, Media asset group or events.

### BR-f8n4 — Local compensation leaves an inaccessible historical tombstone

Compensation of the local creation must soft-delete only the Project with the `projectId` and
`organizationId` created by the workflow. The tombstone and local dependent records may be kept for
diagnostics, but must not be accessible through regular Project queries or block reuse of the name.
A new successful call after compensation must receive a new `projectId`; the old ID must not be
reused or become active.

#### SC-w2c6 — Re-creation after full compensation

The first command created a Project and was then fully compensated. A new command with the same name
passes the uniqueness check, creates a new Project ID and a new consistent set of dependencies; the
old tombstone remains inaccessible and receives no creation events.

#### SC-p5j9 — Isolation of local compensation

While one Project is being compensated, other projects and their local settings exist in the
organization. Compensation changes only the Project created by the workflow and does not delete the
locales, settings or profile of another `projectId`.

### BR-j3d6 — A successful payload contains a ready project

After successful commit and provisioning, `projectCreate` must return `project` with the created
typed ID and the observable saved state, and `userErrors` must be empty. On a business error,
`project` must be `null`; data of another tenant or internal infrastructure details must not appear
in the error payload.

#### SC-b8t7 — Returning the created project

A valid command successfully creates and prepares a project. The payload contains the project with a
new global ID and the saved fields, and `userErrors` is an empty list.

#### SC-g1m7 — The created Project cannot be read for the payload

The workflow reported a successful internal result, but the API cannot read the created Project in
the same organization. The API returns an operational error instead of `project: null` with empty
`userErrors`; the ready resources and events are not compensated as a business error.

### BR-m9x4 — Creation events are published after the project is ready

Only after a successful local commit and full provisioning must the workflow durably publish one
`projectCreated` event for the new project. The event must contain the tenant context, the project
subject and the user actor and use a stable publication identity. An invalid or fully compensated
command must not publish this event.

`projectCreated` must contain `projectId`, `organizationId`, the name, the display name, the first
locale as `defaultLocale` and an audit envelope of version `1` for the `projectCreate` command with
one CREATE operation at position `0`. Audit changes must contain the allowed profile values, but the
display name value and the passed email must be `OMITTED`; credentials, tokens and passwords are not
allowed.

#### SC-g5s3 — Lifecycle event of a ready project

A project has been successfully created and fully prepared. Exactly one `projectCreated` event
exists for its subject, published after the membership became available; the payload identifies the
project, organization, name and default locale, contains a sanitised audit envelope and contains no
credentials, tokens or passwords.

### BR-a8n5 — An event publishing error does not break project readiness

The event must be published only after successful provisioning and must not be a reason to delete a
ready project. If event publishing temporarily fails, the workflow must retry it with the same
identity. If publishing has not completed after retries are exhausted, the workflow ends with an
operational error with a diagnosable delivery state; an already published event is not published
again.

#### SC-j6w2 — Temporary publishing failure

The first attempt to publish `projectCreated` failed. After resumption, there is one project with
all provisioned resources, exactly one `projectCreated` event and no compensation of the ready
project.

#### SC-u7k1 — Unrecoverable publishing failure

Event publishing does not complete after the allowed retries. The workflow does not return a
successful payload, does not delete the ready project and keeps diagnosable workflow, project and
event identifiers for redelivery or intervention.

### BR-r3x7 — Project success is separated from asynchronous consumer readiness

A successful `projectCreate` must mean that the Project, locales, IAM project domain, creator role,
Media asset group and the `projectCreated` event are durably committed. The command must not wait
for consumers to process the event. Events must independently deliver events to each consumer until
acknowledgement or until an explicit observable state of failed delivery. A consumer error must not
compensate the ready Project Project, repeat direct provisioning or change the successful payload of
the original command.

#### SC-v4k1 — Success before downstream provisioning completes

The `projectCreated` event is saved, but consumers have not yet processed the deliveries.
`projectCreate` returns a Project ready for the Admin API; event processing by consumers remains in
an observable delivery state and completes independently.

#### SC-n8h5 — Failed consumer delivery

A consumer exhausted the allowed attempts to process the creation event. The Project, IAM project
domain and Media asset group remain active; the failed delivery keeps the tenant, event ID, consumer
and reason for diagnostics and a controlled retry without a new Project or a repeated publication of
the original event.

### BR-v6b2 — Re-execution does not duplicate the creation result

The idempotent identity of `projectCreate` must be computed from the algorithm version, the
qualified workflow name, `organizationId`, the hash of `actorId`, the organization `resourceId`, the
operation `projectCreate`, `windowMs`, the time window number and the SHA-256 hash of the canonical
command content. The canonical content includes only `name`, `displayName`, `locales`, `status`,
`timezone` and `email`; `requestId`, the processing time, the random `projectId` and other transport
metadata are not part of it.

For the current API, `windowMs` is 5000 milliseconds, and the window number is computed as
`floor(requestTimestamp / windowMs)`. A retry in the same window must receive the same workflow ID.
A retry in the adjacent window must also join the previous execution if the difference between the
`requestTimestamp` of the current command and the stored time of the previous execution is less than
5000 milliseconds. In all other cases a new workflow ID is created.

Idempotency applies only to the same semantic command in the same organization. It does not bypass
authorization: each call must be authorized for the target organization, and the tenant scope of the
workflow must remain equal to the `organizationId` from the command. A redelivery receives the
stored result without a new ID, a second project record, repeated provisioning or additional events.
A retry after the window has ended is a new command and is subject to the name uniqueness rule.

#### SC-p7l4 — Retry in the same window

One creation command is redelivered with the same values of the listed fields and a
`requestTimestamp` within the same 5-second window. Both deliveries receive the result of one
durable execution; there is one project, one set of provisioned resources and one `projectCreated`
event.

#### SC-z6r8 — Retry after the window

After the window has ended, the user repeats the command with the same name. It is processed as a
new command and returns `DUPLICATE_VALUE` without creating a second project or additional
dependencies.

### BR-k4r6 — Idempotency is determined by the normalized command

Before computing the hash, the workflow must bring the command to a single internal semantic form:
missing `status` and `timezone` are replaced with `active` and `UTC`, and a missing `email` and
`email: null` are brought to a single representation of absence. Strings and enum codes are
processed without implicit case changes, and the order of `locales` is preserved because the first
element is `defaultLocale`. Canonicalization must deterministically sort object keys; arrays, as
well as `null` values and string values for fields where `null` has its own semantics, must remain
distinguishable according to the input contract. After that, the same semantic command must have the
same content hash.

#### SC-m8d3 — Retry with equivalent optional fields

The first command does not set `status` and `timezone`, while the retry sets them explicitly as
`ACTIVE` and `UTC` with the same remaining content. Both deliveries join one execution and receive
one result, one project, one provisioning and one `projectCreated` event.

#### SC-w3n8 — Retry with an empty email

The first command does not set `email`, while the retry passes `email: null` with the same remaining
content. Both deliveries join one execution and store the absence of an email in the project without
a second project, provisioning or additional events.

#### SC-q2f7 — Retry with changed content

The repeated command differs in at least the locales, the name, the organization or the actor scope.
It does not join the original execution and is processed according to the regular validation and
uniqueness rules.

### BR-c5t9 — The audit payload strictly limits data disclosure

The audit envelope of the `projectCreated` event must contain exactly one CREATE operation at
position `0`, with a stable type and the project identifier. Changes explicitly list only the
allowed fields and their actual values after defaults are applied; `displayName`, email and any
credentials, tokens, passwords and secrets always have the `OMITTED` state and can never appear in
`value`.

#### SC-z4h6 — Sanitization of audit changes

Creation with a full profile and email publishes an audit envelope with one operation, correct paths
and the values of name, locales, status and timezone. The display name and email values are absent
from the visible part of changes, and secret fields are absent entirely.
