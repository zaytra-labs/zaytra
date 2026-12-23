---
id: "376z"
type: feature
title: "Platform identity for organization reads"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/iam/contract-organization-members]]"
api:
  - Query.organization
  - Query.organizations
implementation:
  - services/iam/src/resolvers/admin/OrganizationQueryResolver.ts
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

### BR-0wvp — Organization fields use safe anonymous semantics

Each root field must limit the result to organizations accessible to the live platform subject.
A lookup must return null for an anonymous caller and a paged list must return an empty connection.

A user with a valid platform OAuth session can look up a visible organization before selecting
an organization for subsequent requests.

#### SC-pm3n — Authenticated organization reads

A user with a live platform session requests `organization` and `organizations` in one document.
Each root field
returns only data visible to this subject, independent of the order and aliases.

#### SC-fq2w — Anonymous organization reads

A client without a valid platform session passes valid selectors and a page size. The single field
returns null and the connection returns no edges or counts of inaccessible records.

### BR-o28g — Only a platform identity can determine access to organizations

A credential issued by an application must confer no membership, ownership, administrative access
or right to select an organization. Reads must have no domain side effects.

#### SC-37uh — An application credential does not open an organization

An application user passes a known organization global ID. The lookup returns null and does not
read a profile or membership.

#### SC-4qpn — Skipped organization field

A directive skips the organization field. No organization lookup or membership check occurs and
no context survives into another request.
