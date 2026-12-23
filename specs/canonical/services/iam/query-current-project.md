---
id: "wb3p"
type: feature
title: "Admin API query `Query.currentProject`"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Query.currentProject
implementation:
  - services/iam/src/api/graphql-admin/schema/project.graphql
  - services/iam/src/resolvers/admin/ProjectQueryResolver.ts
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
  - spec: "s4rd"
    ref: "[[specs/canonical/services/iam/contract-project-read-access]]"
  - spec: "m8kp"
    ref: "[[specs/canonical/services/iam/contract-project-read-model]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-n7w4 — The current project is determined only by the trusted Admin context

`Query.currentProject` must select the project solely by the canonical identity of the
selected project from the verified Admin context of the current request. Client headers, the project
name, the organization identifier or a previously cached context must not substitute this identity
on their own. If the selected project is absent from a valid authenticated context, the field must
return `null` without a global search and without choosing a default project. If the selected
project is not in the accessible set according to the shared read contract, the field must also
return `null` without revealing the reason it is inaccessible. The signed profile snapshot,
including the previous name after the project is renamed, must not be treated as the source of
current fields and must not prevent reading the canonical state by ID.

#### SC-a3j8 — Reading the selected project

The verified Admin context contains a user, an organization and a selected project. The field reads
exactly that project and returns it as `Project`, without accepting an additional identifier from
the client.

#### SC-p9c5 — No project is selected in the context

A valid authenticated request contains no selected project. The field returns `null`, does not pick
the organization's first accessible project and does not perform a global search by name.

#### SC-h8v6 — The selected project is inaccessible to the subject

The verified Admin context contains a selected project that is not in the subject's accessible set
according to the shared read contract. The field returns `null`, does not execute the nested
`Project` fields and does not make it possible to distinguish a missing permission from a missing or
deleted project.

#### SC-r4n2 — The signed snapshot contains the previous project name

After a valid Admin context was issued, the selected project was renamed. A new request with the
still-valid context uses the unchanged ID and verified organization, reads the current record
and returns the new name. The previous name from the snapshot does not cause `UNAUTHENTICATED`
and is not used for lookup.
