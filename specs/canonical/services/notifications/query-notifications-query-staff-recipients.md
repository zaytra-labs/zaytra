---
id: "9ebn"
type: feature
title: "Admin API query `NotificationsQuery.staffRecipients`"
status: draft
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
api:
  - NotificationsQuery.staffRecipients
implementation:
  - services/notifications/src/api/graphql-admin/schema/notifications.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---
