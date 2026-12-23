---
id: "9ebn"
type: feature
title: "Admin API query `Query.notificationStaffRecipients`"
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
api:
  - Query.notificationStaffRecipients
implementation:
  - services/notifications/src/resolvers/admin/QueryResolver.ts
  - services/notifications/src/api/graphql-admin/schema/notifications.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---
