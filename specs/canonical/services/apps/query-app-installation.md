---
id: "oqi6"
type: feature
title: "Admin API query `Query.appInstallation`"
status: verified
service: apps
owners:
  - apps
parent: "[[specs/canonical/services/apps/index]]"
api:
  - Query.appInstallation
implementation:
  - services/apps/src/repositories/manifest/AppManifestSnapshotRepository.ts
  - services/apps/src/repositories/lifecycle/AppLifecycleOperationRepository.ts
  - services/apps/src/resolvers/admin/AppLifecycleOperationConnectionResolver.ts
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

### BR-gq45 — Installation history belongs to its installation

An installation lookup must use the requested typed ID within the selected project. A newer
installation of the same code must not replace the requested instance. The lifecycle history must
be paged through `AppInstallation.lifecycleOperations` and bound to that installation.

#### SC-gq45 — Two installations of the same app

An administrator reads the original installation by ID after a reinstall. Its history excludes
the newer installation. A history cursor from the new installation cannot continue the old one.
