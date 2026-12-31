---
id: "n4c8"
type: feature
title: "Admin API mutations of notification settings"
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
api:
  - Mutation.notificationConfigurationUpdate
  - Mutation.notificationSendTest
implementation:
  - services/notifications/src/resolvers/admin/QueryResolver.ts
  - services/notifications/src/workflows/NotificationEnqueueWorkflow.ts
  - services/notifications/src/resolvers/admin/MutationResolver.ts
  - services/notifications/src/scripts/shared/notificationsAccess.ts
  - services/notifications/src/runtime-declaration.ts
tags:
  - admin
  - graphql
  - mutation
  - rbac
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/shared/broker-workflow-invocation]]"
---

## Requirements

### BR-n4c8 — Changing notification settings requires write access

Changing definition and channel settings, sender addresses, templates and staff recipients, and
sending a test message must require the `write` action on the project resource
`project.notifications`. A preview must require the `read` action. The check applies to every entry
point that changes these settings, not only to the Admin API resolver. A caller without the required
action must get the user error `FORBIDDEN` for the whole request, with a message that names the
resource and the action, and no setting, template, recipient or audit record may change.

For an authorized test send without explicit data, the workflow uses the definition's sample data.
A retry of the same command must keep the original delivery IDs and skip delivery starts that
already have an acknowledgement. Missing command identity must stop the send before the workflow
creates a delivery.

#### SC-n4c8 — A project viewer cannot change the sender address

A member with the project role `viewer` sends `notificationConfigurationUpdate` with a new sender
address for an email channel. The response contains the user error `FORBIDDEN`, the stored sender
address stays the same, and no audit record is written.

#### SC-n4c9 — A project admin changes the sender address

A member with the project role `admin` sends the same update. The response has no user errors and
the channel setting returns the new sender address.

### BR-n4d1 — Built-in roles carry the notification settings resource

The resource `project.notifications` must be granted `read` to the project roles `viewer` and
`manager`, `admin` to the project role `admin`, and `admin` to the organization role `admin`. A
grant of an organization role on this project resource applies to every project of the organization,
so an organization admin can change the settings without a project role.

#### SC-n4d1 — Roles of a new project

A new project is created. Its `viewer` and `manager` roles can read notification settings, and its
`admin` role can change them.

#### SC-n4d2 — An organization admin without a project role

A member with the organization role `admin` and no role in the project changes the sender address.
The response has no user errors and the channel setting returns the new sender address.
