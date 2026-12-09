---
id: "592z"
type: feature
title: "Admin API query `AppsQuery.appLifecycleOperation`"
status: draft
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
api:
  - AppsQuery.appLifecycleOperation
implementation:
  - services/apps/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---
