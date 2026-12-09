---
id: "uych"
type: feature
title: "Admin API query `ProjectQuery.projects`"
status: draft
service: project
owners:
  - project
parent: "[[specs/canonical/services/project/index]]"
api:
  - ProjectQuery.projects
implementation:
  - services/project/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "6ce4"
    ref: "[[specs/canonical/shared/admin-query-resolver]]"
  - spec: "s4rd"
    ref: "[[specs/canonical/services/project/contract-project-read-access]]"
  - spec: "m8kp"
    ref: "[[specs/canonical/services/project/contract-project-read-model]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-p3b7 — The project list is bound to the organization from the verified context

`ProjectQuery.projects` must accept `organizationId` as a global ID of type `Organization` and
decode it before reading. The target organization must match the organization of the verified Admin
context; the ID must not switch the tenant of the request. A corrupted ID or an ID of another type
must return a GraphQL error with `extensions.code: INVALID_ID`, and a request for another
organization, or a request without a selected organization, must return an empty connection without
revealing the existence or number of projects and without selecting the tenant via the argument.
`errors[].path` of a field error must point to the actual response path, taking the aliases of all
segments into account.

#### SC-e7m2 — List of one's own organization

An authenticated administrator passes the global ID of the organization from their Admin context.
The request builds the accessible set only within that organization and applies pagination to it.

#### SC-v5q8 — List of another organization

The administrator passes a valid global ID of an existing other organization. The response contains
`edges: []`, `totalCount: 0`, `hasNextPage: false`, `hasPreviousPage: false`, `startCursor: null`
and `endCursor: null` without reading its projects and without any indication that makes it possible
to distinguish it from a missing organization.

#### SC-q6v4 — Invalid organization ID

The administrator passes a corrupted global ID or the ID of an entity of another type to an
unaliased field. The request returns a GraphQL error with `extensions.code: INVALID_ID` and
`path: ["projectQuery", "projects"]` before reading the organization or projects and does not weaken
the ID to the raw string.

#### SC-c3u7 — List without a selected organization

The verified Admin context contains no organization, and the client passes a valid ID of an existing
organization. The field returns an empty connection without reading its projects; the argument does
not select the tenant even for a site administrator.

### BR-j4c9 — The permission scope determines the accessible set of projects

`ProjectQuery.projects` must build the connection only from the accessible set defined by the shared
project read contract for the target organization. Each accessible project must belong to the
logical set of the connection, each inaccessible one must be excluded before pagination, and an
empty accessible set must yield an empty connection.

#### SC-f2w6 — Access only to the selected project

The subject has no organization-level permission but has `project.profile:read` on the selected
project. The connection contains only the selected project, even if other projects exist in the same
organization.

### BR-n6a4 — The connection paginates only the authorized set

Pagination, `edges`, `pageInfo` and `totalCount` must be computed after the organization, deletion
and authorization restrictions have been applied. `totalCount` must reflect all projects accessible
to the subject regardless of the current cursor and page size and must not include hidden projects.
Each edge must contain an opaque cursor and a `Project` node authorized in the same scope that
admitted it into the connection. The client must pass exactly one positive page size: `first` for
forward reading or `last` for backward reading; the size must not exceed 100. `after` is allowed
only together with `first`, and `before` only together with `last`. A missing size, passing both
`first` and `last`, a non-positive size, exceeding the limit or an incompatible cursor combination
must end with a GraphQL error with `extensions.code: BAD_USER_INPUT` before `organizationId` is
decoded and projects are read. `errors[].path` must point to the actual response path of the field,
taking aliases into account. After the shared Admin context check, the field must validate the
pagination arguments, then decode `organizationId`, then apply tenant and authorization restrictions
and only after that read the accessible set.

#### SC-b8t5 — The total count does not reveal hidden projects

The organization has three projects, but only the selected project is accessible to the subject. The
first page contains one edge, `totalCount` is `1`, and the next-page information does not point to
the two hidden projects.

#### SC-r3h7 — Empty accessible set

The subject has no suitable permission, or the organization has no accessible non-deleted projects.
The connection returns `edges: []`, `totalCount: 0`, `hasNextPage: false`, `hasPreviousPage: false`,
`startCursor: null` and `endCursor: null`.

#### SC-d2m8 — Invalid pagination arguments

The administrator does not pass a page size, passes both `first` and `last`, uses a non-positive
value, requests 101 items or combines `after` with `last` or `before` with `first`. The field
returns a contract error before reading the accessible set and does not return a partial connection.
For an unaliased request the error contains `extensions.code: BAD_USER_INPUT` and
`path: ["projectQuery", "projects"]`.

#### SC-v2k7 — A list error takes the namespace and field aliases into account

The administrator passes invalid pagination through `project: projectQuery` and `list: projects`.
The error contains `extensions.code: BAD_USER_INPUT` and `path: ["project", "list"]`, not the schema
field names `projectQuery` and `projects`.

#### SC-h5q1 — Boundary valid page size

The administrator passes `first: 100` or `last: 100` with a compatible cursor. The field applies
pagination to the authorized set and returns at most 100 edges together with consistent `pageInfo`
and `totalCount`.

#### SC-c8m4 — Forward pages have consistent pageInfo

The accessible set contains five projects. A `first: 2` request without `after` returns the first
two edges, `hasPreviousPage: false`, `hasNextPage: true` and the cursors of the first and last edges
as `startCursor` and `endCursor`. Continuing with `after` returns the next two edges with
`hasPreviousPage: true` and `hasNextPage: true`, and the last page returns the remaining edge with
`hasPreviousPage: true` and `hasNextPage: false`; edges are neither repeated nor skipped.

#### SC-n4t7 — Backward pages have consistent pageInfo

The accessible set contains five projects. A `last: 2` request without `before` returns the last two
edges in canonical order, `hasPreviousPage: true` and `hasNextPage: false`. Continuing with `before`
returns the preceding edges in the same canonical order, sets `hasNextPage: true` and determines
`hasPreviousPage` by whether earlier accessible edges exist; `startCursor` and `endCursor`
correspond to the first and last edges of the returned page.

#### SC-g9p2 — Corrupted cursor

The administrator passes a string that is not a cursor of a supported format, or a cursor of an
unsupported version. The field returns a GraphQL error with `extensions.code: BAD_USER_INPUT` and
the actual response path of the field taking aliases into account, does not start reading from the
boundary of the set and does not return a partial connection.

#### SC-x8q6 — A pagination error takes priority over an invalid ID

An authenticated administrator passes both a corrupted `organizationId` and an invalid combination
of pagination arguments. The field returns a GraphQL error with `extensions.code: BAD_USER_INPUT`
and the actual response path of the field taking aliases into account, does not decode
`organizationId` and does not read the organization or projects.

### BR-u4k9 — Project order and cursors are stable

Accessible projects must be ordered by `createdAt` ascending and by the global stable identity of
`Project` as a unique secondary key. Identical arguments and an unchanged accessible set must yield
the same order. A cursor must be bound to this order and to the effective organization and
authorization scope; a cursor of another request or tenant must be rejected with a GraphQL error
with `extensions.code: BAD_USER_INPUT` instead of starting to read from the first page. Pagination
must use the position in this key order, not an offset. It must not promise a snapshot across
GraphQL requests: a project created after the cursor and falling beyond its boundary may appear on
the next page, and a deleted project or one that became inaccessible must be excluded. The immutable
keys of already returned edges must not cause them to be repeated. A change of the effective
authorization scope between pages must invalidate the previous cursor.

#### SC-z7c2 — Sequential page reading

An administrator with organization-level access reads the first page, then continues with the same
set of permissions and the cursor. The next page neither repeats nor skips a project from the
unchanged accessible set, and the order matches `createdAt` and the stable secondary key.

#### SC-m5p8 — Cursor from another scope

The administrator passes a cursor issued for another organization or another authorization scope.
The request rejects the cursor with a GraphQL error with `extensions.code: BAD_USER_INPUT` and the
actual response path of the field taking aliases into account, and does not reveal a page or the
number of projects of that scope.

#### SC-y3r6 — Permissions changed between pages

After the first page has been returned, the subject loses the organization-level permission and
keeps access only to the selected project, or receives a different effective read scope. Continuing
with the old cursor ends with `BAD_USER_INPUT`, does not reuse the cursor in the new accessible set
and does not reveal the previous `totalCount`.

#### SC-l6d9 — The accessible set changed between pages

Between two requests, with an unchanged authorization scope, a project beyond the cursor boundary is
created and another project is deleted. The next page is computed from the key position of the
cursor: the deleted project is not returned, the new project may appear according to its place in
the order, and previously returned projects with unchanged `createdAt` and ID are not repeated. The
response does not claim a consistent snapshot of the whole set across requests.
