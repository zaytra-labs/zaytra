---
id: "r6wi"
type: feature
title: "Admin API query `UserQuery.mySessions`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - UserQuery.mySessions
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

### BR-stqj — MySessions uses the safe platform authentication semantics

`UserQuery.mySessions` must determine the owner of the list only by the live platform session of the
current request. If the session is missing, revoked or expired, the field must return `[]` without
reading the sessions of an arbitrary user. An application realm credential must be treated as
missing platform authentication and must not open either platform or application sessions.

#### SC-fm7d — Authenticated session list

A platform user with a live session requests `mySessions`. The field builds the list only for the
subject of the current session and does not accept a user ID from the client.

#### SC-a50t — Anonymous session list

A client without a platform session requests `mySessions`. The response is `[]`; no SQL against the
sessions table and no user lookup are performed.

#### SC-6pse — An application user does not see platform sessions

An application realm user passes their credential. The response is `[]`, does not contain their
application sessions and does not disclose the platform sessions of a user with a matching email.

### BR-4u9x — The list contains only live platform sessions of the current user

The field must return all platform sessions that belong to the current subject and have `expiresAt`
strictly later than the moment of reading. Sessions of other users, sessions of any application
realm, and revoked, deleted and expired sessions must be excluded before the result is built. A
matching session ID without a matching user ID must not grant access.

#### SC-zn7t — Several active own sessions

The current user has several unexpired platform sessions. All of them are included in the response,
and no session of another user appears in the list.

#### SC-8pyf — Platform and application sessions are isolated

One person has a platform User and an ApplicationUser with separate sessions. The Admin API
`mySessions` returns only platform realm rows regardless of whether the email or other attributes
match.

#### SC-42yh — Expired and revoked sessions are excluded

The user has an active, an expired and a previously revoked session. The response contains only the
active one; the excluded sessions are not counted and are not returned with `isCurrent: false`.

### BR-4wqz — Session returns metadata without credentials

Each element must contain a global ID of type `Session`, the nullable `ipAddress` and `userAgent`,
`expiresAt`, `createdAt`, `updatedAt` and the non-null `isCurrent`. The field must not return a
session token, access/refresh token, password, internal user ID or data of another realm.
`isCurrent` must be `true` only for the element whose ID matches the session ID of the current
confirmed request context; if this ID is present in the active set, exactly one element must be
current.

#### SC-o7md — Active session metadata

An active session has an IP and a user agent. The response contains a typed global ID and
timestamps, but the serialized result does not contain its token or the user's credential.

#### SC-pdnh — Current and other sessions

The list contains the session of the current request and another active session of the same user.
`isCurrent` is `true` only for the first and `false` for the second.

#### SC-yx5q — Missing IP and user agent

An active session has no stored IP or user agent. The fields return `null`, the element stays in the
list and keeps its non-null ID, dates and `isCurrent`.

### BR-07ct — The list order and snapshot are deterministic within a request

Sessions must be ordered by `createdAt` descending and by stable internal ID ascending for equal
timestamps. All elements of one response must be determined by a single moment of reading, and a
repeated appearance of the same session in the current GraphQL request must use the same
request-scoped result. No snapshot is guaranteed between requests: an expired or revoked session
must disappear, and a new one must appear according to the order. An unexpected read error must not
be masked with an empty list. The operation must not extend, refresh or revoke sessions.

#### SC-24kz — Stable order with identical createdAt

Two active sessions have the same `createdAt`. The tie-breaker ID ensures the same order in repeated
requests while the state is unchanged.

#### SC-6qtj — A session is revoked between requests

The first request contains two active sessions, after which one is revoked. The next request does
not contain it and does not restore it from cache; the remaining session keeps a correct
`isCurrent`.

#### SC-nrxc — Session read error

For an authenticated user, storage fails during the read. GraphQL returns a `mySessions` error with
the actual response path and does not substitute `[]`, a partial list, another user's data or a
stale cross-request result.

### BR-h8vk — The number of active platform sessions has a hard limit

The platform must support no more than 100 concurrently live platform sessions per user. Creating a
new session beyond the limit must atomically revoke the oldest sessions by `createdAt`, and on ties
by stable ID, before the new credential is issued. Therefore `UserQuery.mySessions` can return the
full list without hidden truncation. If storage violates this invariant and contains more than 100
live sessions, the field must fail with a system GraphQL error instead of returning an arbitrary
first 100.

#### SC-h8vk — A new session evicts the oldest one

The user already has 100 live platform sessions. When the next one is created, the oldest session is
atomically revoked, the new credential becomes live, and a subsequent `mySessions` returns exactly
100 sessions in canonical order without the revoked record.

#### SC-p5nd — A violated limit is not masked by truncation

Due to corrupted state, 101 live sessions are found for the user. The field returns a GraphQL error
with the actual response path, does not pick an arbitrary subset and does not present it as the
user's full list.
