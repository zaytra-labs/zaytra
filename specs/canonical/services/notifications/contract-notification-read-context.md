---
id: "l90t"
type: feature
title: "Read access to notification settings and previews"
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
api:
  - Query.notificationDefinitions
  - Query.notificationStaffRecipients
  - Query.notificationPreview
implementation:
  - services/notifications/src/api/graphql-admin/resolvers/index.ts
  - services/notifications/src/resolvers/admin/NotificationDefinitionResolver.ts
  - services/notifications/src/resolvers/admin/QueryResolver.ts
  - services/notifications/src/scripts/shared/notificationsAccess.ts
  - services/notifications/src/api/graphql-admin/schema/notifications.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-n4d3 — Reading notification settings requires read access

The Admin API must require `project.notifications:read` in the selected project or its organization
before resolving definitions, channel settings, templates or staff recipients. Without this grant
the query must return a GraphQL error with code `FORBIDDEN` and message
`Access denied: project.notifications:read` without reading any notification data.

#### SC-n4d3 — An organization member without access to the selected project

An organization member with read access only to another project requests staff recipients in the
selected project. The query returns `FORBIDDEN` and reveals no recipients.

#### SC-n4d4 — Access from a project or organization role

A project viewer and an organization admin without a project role each request the project's staff
recipients. Both receive the list for the selected project.

### BR-gq46 — A preview renders a draft without delivery

`Query.notificationPreview` must require `project.notifications:read` and preserve the typed
preview input and user errors. Rendering must not change stored templates, queue a message,
deliver a test or trigger a workspace refetch. The editor must neither cache draft content in
Apollo nor replace a newer draft with a late response. Only `Mutation.notificationSendTest`
may start a test delivery, with write access.

#### SC-gq46 — A read-only administrator previews a draft

A viewer previews a changed template, then closes the editor. Reopening shows the stored
template. No message was sent. An attempt to send a test is denied. A preview in an inactive
project fails independently of any mutation.
