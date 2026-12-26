---
id: "5723"
type: feature
title: "Admin API query `Organization.applications`"
status: verified
service: iam
owners:
  - iam
parent: "[[specs/canonical/services/iam/index]]"
related:
  - "[[specs/canonical/services/iam/contract-tenant-lifecycle]]"
  - "[[specs/canonical/services/iam/workflow-organization-create]]"
  - "[[specs/canonical/services/iam/contract-rbac]]"
  - "[[specs/canonical/services/iam/contract-admin-oauth]]"
api:
  - Organization.applications
implementation:
  - services/iam/src/resolvers/admin/OrganizationResolver.ts
  - services/iam/src/resolvers/admin/ApplicationResolver.ts
  - services/iam/src/resolvers/admin/ApplicationConnectionResolver.ts
  - services/iam/src/resolvers/admin/adminReadContext.ts
  - services/iam/src/repositories/ApplicationRepository.ts
  - services/iam/src/api/graphql-admin/schema/organization.graphql
  - services/iam/src/api/graphql-admin/resolvers/types.ts
includes:
  - spec: "d23o"
    ref: "[[specs/canonical/services/iam/contract-application-read-context]]"
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-xfag — The application connection is limited to the confirmed organization and permission

`Organization.applications` must take the parent organization as the sole selector and require
`org.applications:read` in the confirmed organization. A tenant mismatch or missing permission must
return a GraphQL error `FORBIDDEN` without `edges`, `totalCount` or other signs of the existence of
applications. The actual response path of the error must take aliases into account.

#### SC-etd8 — List of the selected organization

An authorized administrator passes the global ID of the organization from the Admin context. The
connection is built only from applications that belong to this organization and does not include
applications of another organization that match by name or other fields. A context as IAM signs it
is sufficient; the query does not fail with `UNAUTHENTICATED`.

#### SC-o43q — No permission on the application list

An authenticated member can read the roster but lacks `org.applications:read`. The field fails with
`FORBIDDEN` before reading applications and does not return an empty connection that could be
mistaken for confirmation that there is no data.

#### SC-o2ee — Selector of another organization

The Admin context confirms one organization, and the parent points to another one that the subject
is also a member of. The current request does not switch the tenant, fails with `FORBIDDEN` and does
not read the list or the count of applications of the second organization.

#### SC-6zpw — Invalid list organization ID

A client passes a corrupted ID or an ID of type `Application` in `organization(by: { id: ... })`.
The field returns `INVALID_ID` with the actual response path before reading the organization or
applications.

### BR-h63s — Filters are applied within the authorized set

`where.search` must, after trimming surrounding whitespace, perform a case-insensitive substring
search across both `name` and `displayName`. A non-empty normalized search must not exceed 256
Unicode code points; exceeding it must return `BAD_USER_INPUT` before the read. A search that is
empty after normalization must not restrict the set. `where.status` must restrict the lifecycle to
the values `ACTIVE` and `ARCHIVED`; a single value selects the corresponding state, while absence,
an empty list or both values select both states. Search and status must be combined with logical AND
and applied after the organization restriction, but before pagination and the computation of
`totalCount`.

#### SC-khcu — Searching for an active application

The selected organization has an active and an archived application with similar names, and another
organization has an exact match. A filter with the search in a different case and `status: [ACTIVE]`
returns only the active match of the selected organization.

#### SC-0i25 — Selecting archived applications

The filter `status: [ARCHIVED]` returns archived applications and excludes active ones. `totalCount`
equals the number of archived matches before limiting to the current page.

#### SC-j7na — Empty or full status filter

The client does not pass status, passes `[]` or `[ACTIVE, ARCHIVED]`. In all three cases the
lifecycle by itself excludes neither active nor archived applications; repeated values do not change
the result.

#### SC-g5ds — An overly long search is rejected

After trimming surrounding whitespace, the search contains 257 Unicode code points. The field
returns `BAD_USER_INPUT` with the actual response path, does not perform a partial search by the
first characters and does not read `totalCount`.

### BR-t71p — Pagination has a bounded Relay contract

The connection must support forward reading via `first` and an optional `after`, and backward
reading via `last` and an optional `before`. A missing size must fail with `BAD_USER_INPUT`. An
explicit size must be positive and must not exceed 100; simultaneous `first` and `last`, `after`
without forward mode, `before` without backward mode, both cursors, or a corrupted cursor must
return `BAD_USER_INPUT` before reading applications. `first: 100` and `last: 100` must be allowed.

#### SC-88pq — Explicit first page

An authorized client selects `first: 20`. The field returns at most 20 edges in canonical order and
consistent `pageInfo` and `totalCount`. Omitting both sizes fails.

#### SC-0dwa — Invalid pagination combination

The client passes both `first` and `last`, a non-positive size, a size of 101 or an incompatible
cursor. The field returns `BAD_USER_INPUT` with the actual response path, does not read the set and
does not return a partial connection.

#### SC-775v — Corrupted cursor

The client passes a string that is not a cursor of a supported version or belongs to another
connection type. The field returns `BAD_USER_INPUT` instead of starting to read from the beginning
of the list.

### BR-4epf — Edges, pageInfo and totalCount are computed over the same set

Each edge must contain an opaque cursor and an `Application` node of the same organization.
`totalCount` must reflect all applications matching the tenant and filters, regardless of the cursor
and page size. `hasNextPage` and `hasPreviousPage` must be computed relative to the full filtered
set; `startCursor` and `endCursor` must match the cursors of the first and last edge. An empty set
must return `edges: []`, `totalCount: 0`, both page flags equal to `false` and both cursors equal to
`null`.

#### SC-qtae — Consecutive forward pages

The filtered set contains five applications. A `first: 2` request, a continuation via `after` and
the last page return all five nodes without duplicates or gaps; `totalCount` stays equal to 5, and
the page flags reflect whether there are previous and next edges.

#### SC-pssk — Empty connection

The selected organization has no applications matching search and status. The response contains the
full empty Relay contract with no nodes from another organization and no "no data" error.

### BR-hr4w — Ordering and cursors are deterministic and bound to the request

Without `orderBy`, applications must be ordered by `createdAt` descending and by stable ID
ascending. A passed `orderBy` must be applied in the client-specified sequence to the fields `NAME`,
`DISPLAY_NAME`, `CREATED_AT` and `UPDATED_AT`, followed by the stable ID as a unique tie-breaker
key. An empty `orderBy` must mean the default order; a repeated field or more than four elements
must return `BAD_USER_INPUT`. A cursor must be bound at least to the organization, the normalized
filters and the effective order; a cursor from another scope or another set of filters must return
`BAD_USER_INPUT`. The cursors of a page must work in both directions, so that a client can go back
from a page that it reached with `after`.

#### SC-u6rf — Identical timestamps do not break the order

Two applications have the same `createdAt`. When sorting by `CREATED_AT asc`, the pages use the
stable tie-breaker ID and return both applications exactly once, and repeating the first request
yields the same order and the same cursors.

#### SC-pn4d — Cursor of another organization or filter

The client passes a cursor issued for another organization, search, status or orderBy. The field
returns `BAD_USER_INPUT`, does not disclose the page or `totalCount` of the original set and does
not restart pagination from the beginning.

#### SC-m3hu — Ambiguous sorting is rejected

The client passes the same sort field twice with different directions or more than four elements.
The field returns `BAD_USER_INPUT` before the read; an empty list uses the canonical default order.

#### SC-af34 — The set changed between pages

Between requests, an application beyond the cursor boundary is created and another one is archived.
The next page is computed by key position and the current filters: it does not promise a
cross-request snapshot, does not repeat already returned nodes with immutable keys, and includes or
excludes changed records according to their current state and position in the order.

### BR-k9lu — Connection nodes use the single Application model

Each node must be loaded by the minimal pair of `organizationId` and application ID in the context
of the current request and return the same canonical model as `Organization.application`. Active and
archived nodes must keep consistent `status`, `archivedAt`, revision, global IDs and timestamps;
nested sensitive fields must apply their own permissions. A load error for one node must not
substitute data from a neighbouring application or a stale cross-request cache.

#### SC-zmpk — Active and archived nodes in the same connection

A request without a status filter returns an active and an archived application. Each node has the
correct organization and lifecycle, and a direct read of the same IDs returns the same values.

#### SC-lchm — Node load error

After the page is built, storage fails while loading one application. GraphQL keeps the error with
the actual response path, including the alias and the edge index, and applies the standard schema
nullability; the response does not replace the node with another application or an empty successful
object.
