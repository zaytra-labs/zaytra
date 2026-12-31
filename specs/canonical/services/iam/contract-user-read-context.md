---
id: "n8cn"
type: feature
title: "Platform identity for Admin reads"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/iam/query-authorization-check]]"
api:
  - Query.currentUser
  - Query.authorizationCheck
implementation:
  - services/iam/src/resolvers/admin/UserQueryResolver.ts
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

### BR-wnxd — Platform reads use safe independent results

Each root field must use the current request's platform session. Missing authentication must
produce null for `currentUser`, and a negative decision for a
valid `authorizationCheck`. A field must never construct an identity from caller input.

#### SC-5rl0 — Authenticated platform reads

A client selects `currentUser` and `authorizationCheck` under separate root aliases.
All use the same verified subject. A decision grants no authority for a subsequent command.

#### SC-ptof — Anonymous platform reads

The same fields return null and a negative decision to an anonymous caller.
A malformed authorization tuple reports its own error at its actual response path.

### BR-h0r7 — An application realm does not substitute for a platform user

A credential issued in an application realm must never identify the subject of these fields.
Only selected fields may load their data.

#### SC-kame — A public user requests a platform profile

An application user requests a platform profile with a valid application credential. The gateway
rejects the request before resolving the profile.

#### SC-1yvi — Skipped reads

A directive skips a platform field. No lookup or side effect occurs for the skipped field.
