---
id: "m4lx"
type: feature
title: "App catalog and installation permissions"
status: verified
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
api:
  - Query.apps
  - Query.appInstallation
  - Mutation.appInstallationCheckReadiness
implementation:
  - services/apps/src/api/graphql-admin/resolvers/index.ts
  - services/apps/src/resolvers/admin/mutations/AppInstallationMutationResolver.ts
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

### BR-gq43 — App reads and active checks have independent policies

`Query.apps` and `Query.appInstallation` must require `project.apps:read`. Extension visibility
must depend on the extension's own permissions, installation and scopes. A readiness probe must
require the separate configure action and must never run as a side effect of a read.

#### SC-gq43 — Catalog access without permission to configure

A project reader can load an installation. An explicit readiness check is denied before contacting
the app. An extension whose own grants are satisfied is still visible to a user lacking catalog
access.
