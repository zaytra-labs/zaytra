---
id: "1rv3"
type: feature
title: "Admin API query `Query.notificationDefinitions`"
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
api:
  - Query.notificationDefinitions
implementation:
  - services/notifications/src/resolvers/admin/NotificationDefinitionResolver.ts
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

## Requirements

### BR-gq47 — An optional key selects one definition

`Query.notificationDefinitions` must return the registry when the key is absent. A supplied
key must select exactly that definition before any nested settings or templates are loaded.
An unknown key must produce `NOT_FOUND` after the access check and must not fall back to listing
all definitions.

#### SC-gq47 — A known key and an unknown key

A reader selects one known key and receives only its definition and channels. Repeating the
request with an unknown key produces a field error and no nested data load.
