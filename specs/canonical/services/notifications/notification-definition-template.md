---
id: "i2pp"
type: feature
title: "Notification template by definition, channel and locale"
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
api:
  - NotificationDefinition.template
implementation:
  - services/notifications/src/loaders/TemplateLoader.ts
  - services/notifications/src/resolvers/admin/NotificationDefinitionResolver.ts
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

### BR-gq48 — Notification template by definition, channel and locale

`NotificationDefinition.template` must use the key of the authorized parent and the requested channel and locale. Batched loading must keep each project, key, channel and locale separate.

#### SC-gq48 — Independent results in one request

A document selects two locales under aliases on a definition. Each result renders only the matching locale. A different project cannot reuse either override.
