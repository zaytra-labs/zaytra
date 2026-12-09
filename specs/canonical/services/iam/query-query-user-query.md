---
id: "n8cn"
type: feature
title: "Admin API query `Query.userQuery`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - Query.userQuery
implementation:
  - services/iam/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-wnxd — The user namespace is available with safe negative results

`Query.userQuery` must return a non-null `UserQuery` namespace regardless of whether platform
authentication is present. In the absence of a live platform session, nested fields must return
their designated safe results: `current` returns `null`, `mySessions` an empty list and `authorize`
a negative payload. The namespace must not synthesize a user from client arguments or headers.

#### SC-5rl0 — Opening the namespace by the current user

A user with a live platform session requests `userQuery`. The field returns a non-null namespace
with the subject and session ID of the current request context, and nested fields use exactly this
identity.

#### SC-ptof — Anonymous opening of the user namespace

A client without a session requests `current`, `mySessions` and `authorize` in one `userQuery`. The
namespace stays non-null; the results are `null`, `[]` and `allowed: false` respectively, and no
user, session or policy data is disclosed.

### BR-h0r7 — An application realm does not substitute for a platform user

A credential of a user of a separate application realm must not be used as the identity of the
platform Admin API. With such a credential, `UserQuery` must apply the same safe semantics as in the
absence of a platform session. Creating the namespace must not read the user, perform an RBAC check,
change state, start a workflow or keep context between requests.

#### SC-kame — A public user requests a platform profile

An application realm user passes a valid public access token to the Admin API and requests
`userQuery.current`. The field returns `null`, does not map the application user to a platform
`User` and does not disclose the profile of an administrator with a matching email or other
attribute.

#### SC-1yvi — Namespace without executed nested fields

The nested fields of `userQuery` are skipped by GraphQL directives. Creating the namespace does not
read the user, sessions or Casbin policies and produces no domain or external side effect.
