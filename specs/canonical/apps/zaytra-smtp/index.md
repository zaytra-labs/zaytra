---
id: "ap5m"
type: library
title: SMTP App specification
status: verified
owners:
  - apps
api:
  - Query.smtpProviderPresets
  - Query.smtpConfigurations
  - Query.smtpConfiguration
  - Mutation.smtpConfigurationCreate
  - Mutation.smtpConfigurationUpdate
  - Mutation.smtpConfigurationDelete
implementation:
  - apps/zaytra-smtp/src/connections/SmtpConnectionRepository.ts
  - apps/zaytra-smtp/src/api/graphql-admin/resolvers/MutationResolver.ts
  - apps/zaytra-smtp/src/api/graphql-admin/resolvers/QueryResolver.ts
  - apps/zaytra-smtp/src/api/graphql-admin/resolvers/context.ts
  - apps/zaytra-smtp/src/index.ts
  - apps/zaytra-smtp/app.manifest.ts
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
  - spec: "486j"
    ref: "[[specs/canonical/services/apps/workflow-app-smtp-install]]"
  - spec: "2itz"
    ref: "[[specs/canonical/services/apps/workflow-app-smtp-update]]"
  - spec: "48lu"
    ref: "[[specs/canonical/services/apps/workflow-app-smtp-uninstall]]"
tags:
  - app-sdk
---

## Requirements

### BR-gq52 — SMTP configuration belongs to the selected installation

The SMTP app must supply its own presets, configuration page, configuration lookup and create,
update and delete commands. Each read, including a federated reference, must verify the app
installation and `project.apps:read`. Each write must verify the installation and
`project.apps:write`. A result must not expose a stored password.

#### SC-gq52 — Manage a configuration

An authorized administrator reads presets, creates and edits a configuration, activates it and
disconnects it. Reads use the selected installation throughout. A different installation cannot
read or change it by copying the ID.
