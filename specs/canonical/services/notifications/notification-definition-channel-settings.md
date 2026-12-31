---
id: "u4un"
type: feature
title: "Channel settings of a notification definition"
status: verified
service: notifications
owners:
  - notifications
parent: "[[specs/canonical/services/notifications/index]]"
api:
  - NotificationDefinition.channelSettings
implementation:
  - services/notifications/src/loaders/SettingsLoader.ts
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

### BR-gq49 — Channel settings of a notification definition

`NotificationDefinition.channelSettings` must return settings for the allowed channels of the authorized parent. Missing overrides must use that definition’s defaults. Related settings must be loaded in batches within the current request.

#### SC-gq49 — Independent results in one request

A reader selects several definitions with a shared channel. Each uses its own settings, including defaults for missing overrides. The number of storage reads stays bounded.
