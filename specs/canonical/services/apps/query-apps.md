---
id: "ttnr"
type: feature
title: "Admin API query `Query.apps`"
status: verified
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
api:
  - Query.apps
implementation:
  - services/apps/src/api/graphql-admin/filters.codegen.ts
  - services/apps/src/repositories/app/AppRepository.ts
  - services/apps/src/resolvers/admin/QueryResolver.ts
  - services/apps/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-gq44 — Catalog selection by exact code

`Query.apps(first: 1, where: { code: { _eq: ... } })` must return the exact matching definition
independently of installation state. Unknown codes must produce zero nodes and a count of zero.
The connection must retain declared filters, ordering and cursor scope.

#### SC-gq44 — Catalog lookup before and after installation

An administrator queries an available code, installs it, then queries the same code and a missing
one. The first two results contain the same definition. Only the installed result has a current
installation. The missing code yields an empty connection.
