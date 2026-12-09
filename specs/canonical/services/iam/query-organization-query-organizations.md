---
id: "cp87"
type: feature
title: "Admin API query `OrganizationQuery.organizations`"
status: draft
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
api:
  - OrganizationQuery.organizations
implementation:
  - services/iam/src/api/graphql-admin/schema/organization.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-uyff — The connection contains only organizations currently accessible to the user

`OrganizationQuery.organizations` must build the set from all non-deleted organizations in which the
current platform user has live membership, including ownership and any role. A site-admin with
global effective access must see all non-deleted organizations. The selected organization of the
Admin context must not narrow this user list. An anonymous subject, an application realm credential
and a user without accessible organizations must receive an empty connection without profiles being
read and without an authentication error.

#### SC-260i — The owner and a member see accessible organizations

A user owns one organization and is a member of a second one with the member role. Both
organizations are included in the connection, and an organization without the user's membership is
absent regardless of its name or the selected tenant.

#### SC-0s91 — New and anonymous users receive an empty connection

A user without membership and a client without a platform session run the query in turn. Both
responses contain `edges: []`, `totalCount: 0`, `hasNextPage: false`, `hasPreviousPage: false`,
`startCursor: null` and `endCursor: null` without disclosing the total number of organizations in
the system.

#### SC-75hp — Removing membership immediately narrows the list

After the user is removed from an organization, a new query contains it neither in edges nor in
`totalCount`; the previous Admin context and page cache do not retain access.

#### SC-79ut — A site-admin gets the global accessible set

A platform site-admin requests the list without a selected organization. The connection may contain
all non-deleted organizations, but does not include soft-deleted records and applies the same
filters and pagination as for a regular user.

### BR-69si — Filters are applied after the access restriction

`where` must be applied only to the accessible set and support `_and`, `_or`, `_not` and the typed
filters `id`, `name`, `displayName`, `createdAt` and `updatedAt` according to the GraphQL schema.
The normalized `where` tree must not have a logical operator depth greater than 8 or contain more
than 100 atomic predicates; exceeding these must return `BAD_USER_INPUT` before the read. All
`IDFilter` values must be decoded as Global IDs of type `Organization`; a corrupted ID or an ID of
another type must return `INVALID_ID` before reading organizations. `totalCount` must be computed
after membership, deletion and the full `where`, but before the cursor and page limit. The filter
must not turn into a global search across inaccessible organizations.

#### SC-b4t3 — Logical filter on profile and date

The user has several accessible organizations. A combination of `_and`, `_or` and `_not` on name,
displayName and timestamps returns only accessible matches, and an inaccessible organization with
the same profile does not affect edges or `totalCount`.

#### SC-guoe — Filter by global ID

`where.id._in` contains valid IDs of an accessible and an inaccessible organization. The connection
returns only the accessible one. If one element has the wrong type or is corrupted, the whole field
returns `INVALID_ID` and does not perform a partial read.

#### SC-z1fa — Logical filter complexity is limited

A client passes a tree of depth 9 or 101 atomic predicates. The field returns `BAD_USER_INPUT` with
the actual response path, does not partially simplify the tree and does not read the accessible set.

### BR-tezn — Pagination is bounded and consistent with Relay

The field must support `first` with an optional `after` and `last` with an optional `before`. If no
size is given, a forward page of size 20 must be applied. An explicit size must be positive and must
not exceed 100; simultaneous `first` and `last`, an incompatible cursor, both cursors, a size of 0,
a negative value or a size of 101 must fail with `BAD_USER_INPUT` before reading organizations.
`first: 100` and `last: 100` must be allowed. The cursor must be opaque and validated against the
version and connection type.

#### SC-tvvl — Default page

The user has more than 20 accessible organizations, and no size is passed. The field returns the
first 20 in canonical order, `hasNextPage: true` and a `totalCount` equal to the full accessible and
filtered set.

#### SC-tiht — Invalid pagination arguments

A client passes both `first` and `last`, a non-positive size or 101 elements, or combines `after`
with backward mode or `before` with forward mode. The field returns `BAD_USER_INPUT` with the actual
response path and does not return a partial connection.

#### SC-gwsp — Forward and backward pages

The accessible set contains five organizations. Consecutive `first: 2` pages and `last: 2` pages
return nodes in the same canonical order without duplicates or gaps; the flags, startCursor and
endCursor are consistent with whether there are edges before and after the current page.

#### SC-nhil — Corrupted cursor

A client passes an arbitrary string, a cursor of another connection type or of an unsupported
version. The field returns `BAD_USER_INPUT`, does not start reading from the beginning and does not
disclose `totalCount`.

### BR-q1no — Organization ordering and cursor scope are deterministic

Without `orderBy`, organizations must be ordered by `createdAt` descending and by stable ID
ascending. A client `orderBy` must be applied in the specified sequence to `name`, `displayName`,
`createdAt` and `updatedAt`, and the stable ID must be appended as a unique tie-breaker key. An
empty list must mean the default order; a repeated field or more than four elements must return
`BAD_USER_INPUT`. The position of `null` must be deterministic and included in the cursor semantics.
A cursor must be bound to the subject, the normalized `where`, the effective order and the
direction; reusing it in another user or filter set must return `BAD_USER_INPUT`.

#### SC-yn9f — Identical sort values

Several accessible organizations have the same value of the primary sort field. The stable
tie-breaker ID ensures a reproducible order, and consecutive pages return each organization exactly
once.

#### SC-tran — Cursor of another user or filter

A client passes a cursor issued to another user or for a different where or orderBy. The field
returns `BAD_USER_INPUT` and does not disclose the page or count of the original accessible set.

#### SC-q4ye — A repeated sort field is rejected

`orderBy` contains the same field twice or five elements. The field returns `BAD_USER_INPUT` before
the read; an empty list applies the canonical default order.

### BR-stfa — The connection reflects the current set without a cross-request snapshot

Each edge must contain an opaque cursor and a canonical `Organization` node; `totalCount`,
`pageInfo` and edges must be computed over the same current accessible set. An empty page must have
`startCursor: null` and `endCursor: null`. No snapshot is guaranteed between GraphQL requests: a new
membership or organization may appear according to its position in the order, and a removed
membership or soft-deleted organization must disappear. Already returned nodes with immutable keys
must not be repeated because of an offset shift.

#### SC-bof5 — Empty result after filtering

The user has organizations, but none match where. The field returns the full empty Relay contract
and `totalCount: 0` without substituting inaccessible matches.

#### SC-lbue — Access changed between pages

After the first page, the user loses membership in one organization and gains membership in another.
The continuation uses the current accessible set and key position: the removed organization is not
returned, the new one may appear according to the order, and previously returned unchanged nodes are
not repeated.

#### SC-mxvn — Connection read error

Storage fails while reading the accessible set or the count. GraphQL returns an error with the
actual response path and does not mask it with an empty connection, a partial `totalCount`, another
user's data or a stale cache.
