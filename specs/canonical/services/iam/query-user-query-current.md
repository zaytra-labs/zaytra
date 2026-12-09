---
id: "gj2u"
type: feature
title: "Admin API query `UserQuery.current`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - UserQuery.current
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

### BR-klzv — Current is determined by the live platform session

`UserQuery.current` must select the user exclusively by the subject of the live platform session of
the current request. A client-supplied ID, email, selected organization, project, header or previous
context must not substitute for this identity. If the platform session is missing, revoked or
expired, the field must return `null` without looking up the user by other attributes. An
application realm credential must not be treated as a platform session.

#### SC-qbdx — Current platform user

A client passes a valid platform session. The field loads the `User` by the stable subject of this
session and returns exactly that user, regardless of the selected organization or project.

#### SC-bzqg — Request without a session

An anonymous client requests `current`. The field returns `null`, does not pick the first user and
does not perform a lookup by email, IP or other headers.

#### SC-fwpr — An application credential does not return an Admin User

An application realm user passes a valid access token. `current` returns `null`, does not map it to
a platform user with the same email and does not disclose the Admin profile.

### BR-6pqk — Current returns the current safe User model

An accessible `User` must return a global ID of type `User` and the current public schema fields:
`email`, `emailVerified`, the nullable `firstName`, `lastName`, `avatar`, `locale`, `isAdmin`,
`isForbidden`, `isDeleted`, `createdAt`, `updatedAt` and the non-null `isProfileComplete`. The
Federation reference `avatar`, if set, must use a global ID of type `File`. `isProfileComplete` must
be `true` only when both firstName and lastName are non-empty after trimming surrounding whitespace.
The response must not contain a password hash, credential, access/refresh token, session token or
internal ID.

#### SC-z0j1 — Full current profile

An authenticated user with filled-in names and an avatar requests `current`. The response contains
global IDs, the current stored fields, a typed File reference and `isProfileComplete: true` without
authentication secrets.

#### SC-qrm8 — Incomplete profile

FirstName or lastName is missing, empty or consists of whitespace. `current` returns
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

The user changes firstName, lastName or avatar while keeping the same session. The next `current`
request returns the new canonical state, not the profile from the old token snapshot.

#### SC-m362 — The subject no longer resolves to a User

The session refers to a missing or canonically inaccessible user. The field returns `null`, does not
synthesize an object from claims and does not execute its nested fields.

#### SC-aszq — Failure reading the current user

After the session is confirmed, storage fails while loading the User. GraphQL returns an error with
the actual response path and does not replace it with `null`, another user's profile or a stale
cache.
