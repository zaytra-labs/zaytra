---
id: "gj2u"
type: feature
title: "Admin API query `Query.currentUser`"
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/operations/contract-instance-settings]]"
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/contract-realm-account]]"
  - "[[specs/canonical/services/iam/contract-auth-realms]]"
  - "[[specs/canonical/services/iam/contract-platform-credentials]]"
  - "[[specs/canonical/services/iam/query-authorization-check]]"
  - "[[specs/canonical/services/iam/contract-live-authorization]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
api:
  - Query.currentUser
related_adrs:
  - "[[specs/docs/adrs/iam-authentication-storage]]"
implementation:
  - services/iam/src/loaders/Loader.ts
  - services/iam/src/api/graphql-admin/contextMiddleware.ts
  - services/iam/src/resolvers/admin/UserResolver.ts
  - services/iam/src/api/graphql-admin/schema/base.graphql
  - services/iam/src/resolvers/admin/UserQueryResolver.ts
  - services/iam/src/api/http/admin-context/AdminContextResolver.ts
  - services/iam/src/repositories/user/UserRepository.ts
  - services/iam/src/repositories/auth-session/AuthSessionRepository.ts
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-klzv — Current is determined by the live platform session

A session that has expired according to PostgreSQL must no longer identify the caller, even
when the IAM clock lags behind the database.

`Query.currentUser` must select the user exclusively by the subject of the live platform session of
the current request. A client-supplied ID, email, selected organization, project, header or previous
context must not substitute for this identity. An IAM cookie alone does not establish a subject.
Without credentials the field must return `null`. The gateway must reject an invalid, expired or
revoked bearer before field execution. An application credential cannot identify a platform subject.

#### SC-qbdx — Current platform user

A client passes a valid platform session. The field loads the `User` by the stable subject of this
session and returns exactly that user, regardless of the selected organization or project. The
session ID and user ID must identify the same live platform session.
An opaque platform ID survives a batched profile lookup unchanged. The result exposes no site
administrator flag.

#### SC-bzqg — Request without a session

An anonymous client requests `currentUser`. The field returns `null`, does not pick the first user and
does not perform a lookup by email, IP or other headers.

#### SC-fwpr — An application credential does not return an Admin User

An application realm user passes a valid access token. The gateway returns 401 `TOKEN_INVALID`
before resolving `currentUser`. No profile with the same email is disclosed.

### BR-6pqk — Current returns the current safe User model

An accessible `User` must return a global ID of type `User` and the current public schema fields:
`email`, `emailVerified`, the nullable `firstName`, `lastName`, `avatar`, `locale`,
`isForbidden`, `isDeleted`, `createdAt`, `updatedAt` and the non-null `isProfileComplete`. The
Federation reference `avatar`, if set, must use a global ID of type `File`. The internal attachment
ID must remain private to IAM and Media. `isProfileComplete` must
be `true` only when both firstName and lastName are non-empty after trimming surrounding whitespace.
The response must not contain a password hash, credential, access/refresh token, session token or
internal ID.

#### SC-z0j1 — Full current profile

An authenticated user with filled-in names and an avatar requests `currentUser`. The response contains
global IDs, the current stored fields, a typed File reference and `isProfileComplete: true` without
authentication secrets.

#### SC-qrm8 — Incomplete profile

FirstName or lastName is missing, empty or consists of whitespace. `currentUser` returns
`isProfileComplete: false`, keeps the nullable fields as `null` and does not substitute values from
the email.

#### SC-0ntl — Nullable avatar and locale

The user has no avatar or locale configured. The corresponding fields are `null`; the User object
and its non-null fields remain valid.

### BR-paue — The profile is read from the canonical state of the current request

Mutable user fields must not be taken from a stale JWT or a cross-request cache. After the profile
changes, a new request must load the current canonical state by the unchanged subject. If the live
session no longer corresponds to an existing accessible platform user, the field must return `null`
without restoring from claims; an unexpected storage error must remain a GraphQL error and must not
be masked as an ordinary absence. The request must not change the user or the session.

#### SC-r6bh — The profile changed after the token was issued

The user changes firstName, lastName or avatar while keeping the same session. The next `currentUser`
request returns the new canonical state, not the profile from the old token snapshot.

#### SC-m362 — The subject no longer resolves to a User

The session refers to a missing or canonically inaccessible user. The field returns `null`, does not
synthesize an object from claims and does not execute its nested fields.

#### SC-aszq — Failure reading the current user

After the session is confirmed, storage fails while loading the User. GraphQL returns an error with
the actual response path and does not replace it with `null`, another user's profile or a stale
cache.
