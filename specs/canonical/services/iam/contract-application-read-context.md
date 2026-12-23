---
id: "d23o"
type: feature
title: "Verified context for application reads"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/iam/contract-rbac]]"
api:
  - Organization.application
  - Organization.applications
implementation:
  - services/iam/src/resolvers/admin/OrganizationResolver.ts
  - services/iam/src/resolvers/admin/ApplicationResolver.ts
  - services/iam/src/resolvers/admin/adminReadContext.ts
  - services/iam/src/api/graphql-admin/resolvers/index.ts
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-kpgt — Application reads require platform Admin authentication

After a visible parent organization has been resolved, each application field must require a live
platform session and a verified Admin context with a selected organization. The signed subject, user
ID and session ID must agree with the platform session; the subject names the user in the form that
IAM signs. An inconsistent identity must fail with `UNAUTHENTICATED` before decoding an application
ID or reading applications.

Selecting a parent organization by ID does not select it for the platform session. The request must
carry the selected organization in its verified Admin context.

#### SC-77qg — Platform session and selected organization

A platform administrator selects `application` and `applications` on the same visible
`Organization`. Each field checks the current permissions for that parent independently. Access to
the membership roster alone does not grant application access.

#### SC-q9fx — Anonymous application read

An anonymous organization lookup returns null without resolving an application. A direct application
reference without verified Admin context fails with `UNAUTHENTICATED` before reading the record.

#### SC-12bf — An application user token is insufficient

An application credential alone opens neither a parent organization nor application data.

### BR-cgm5 — The parent preserves the verified scope

Both fields and federated references must match the verified organization and separately enforce
`org.applications:read`. A representation cannot select a tenant or grant authority. Unselected
fields must perform no application reads or side effects.

#### SC-zcdz — A parent without application fields

A client selects only the organization's name. Resolving the parent does not load applications.

#### SC-xp35 — An accessible parent in another organization

A subject has access to two organizations. Selecting application fields on the other organization
does not switch the signed scope. The single result is null and a list request reports `FORBIDDEN`.
