---
id: "ytki"
type: feature
title: "Admin API query `Query.files`"
status: verified
service: media
owners:
  - media
parent: "[[specs/canonical/services/media/index]]"
api:
  - Query.files
implementation:
  - services/media/migrations/domains/9000_relation_filters/9002_relation_filters__library_visibility.sql
  - services/media/src/repositories/FileRepository.ts
  - services/media/src/api/graphql-admin/filters.codegen.ts
  - services/media/src/resolvers/admin/connection/FileConnectionResolver.ts
  - services/media/src/resolvers/admin/MediaQueryResolver.ts
  - services/media/src/api/graphql-admin/schema/base.graphql
includes:
  - spec: "qge5"
    ref: "[[specs/canonical/services/media/contract-media-read-context]]"
  - spec: "m7rf"
    ref: "[[specs/canonical/services/media/contract-file-read-model]]"
tags:
  - admin
  - graphql
  - query
---

## Requirements

### BR-s4m7 — `files` builds the set only from the asset group of the selected project

`Query.files` must apply the project-owned asset group of the selected project as a mandatory
constraint before user filters, sorting, pagination, and counting. `where`, `orderBy`, a cursor, or
an ID inside a filter must not weaken or replace this boundary. If the project has no asset group,
the field must return an empty non-null connection without creating a group and without a global
lookup.

#### SC-f6v9 — List of files of the selected project

The storage contains files of two projects with matching attributes. The query returns only files of
the project-owned asset group of the selected project, and `totalCount` does not include files of
the other project.

#### SC-c3n8 — The project has no asset group

The selected project has no media asset group. The field returns `edges: []`, `totalCount: 0`,
`hasNextPage: false`, `hasPreviousPage: false`, `startCursor: null`, and `endCursor: null` without
creating canonical state.

#### SC-p9a4 — A filter tries to select a foreign asset group

An administrator sets in `where` the asset group identifier of another project. The mandatory tenant
constraint is combined with the filter via logical AND; the response stays empty and does not expose
the number or properties of the foreign files.

#### SC-fl48 — Missing organization on a library page

A page request reaches the repository with a project and no organization. It must fail before
reading the project library.

### BR-d7k1 — `state` explicitly defines the lifecycle set

The `state` argument must default to `ACTIVE`. `ACTIVE` must include only files without soft delete,
`DELETED` only soft-deleted files, and `ALL` both sets of the selected asset group. The same
lifecycle scope must apply to `edges` and `totalCount`. Deletion states of another project and files
with a different form of ownership must not end up in any set.

#### SC-u2h5 — Default state

The selected project has an active and a soft-deleted file. A query without `state` returns only the
active file and counts only the active set.

#### SC-z8r3 — Reading trash and all files

A query with `state: DELETED` returns only soft-deleted files with their lifecycle fields. A
separate query with `state: ALL` returns active and soft-deleted files in one ordered scope, without
including files of another tenant.

### BR-g5w9 — Filters and sorting apply to the allowed lifecycle set

`where` must support the comparisons declared by the schema and the logical `_and`, `_or`, `_not`,
and all entity IDs must be validated as global IDs of the expected type before the read is executed.
`orderBy` must be applied in the order of the passed elements and always be supplemented with the
unique stable key `File.id` if it does not itself ensure uniqueness. A corrupted filter ID, an
unsupported field, or an unsupported value must fail the field with a GraphQL contract error before
a partial connection is returned.

#### SC-r1x6 — Composite filter

An administrator combines filters by provider and processing status via `_and` within
`state: ACTIVE`. The response contains only active files of the selected project that satisfy both
conditions, and `totalCount` is computed with the same effective filter.

#### SC-n6b4 — Several sort fields

An administrator sets `orderBy` by `createdAt` and `originalName`. The edges follow this order, ties
are broken by the stable `File.id`, and the same unchanged set yields the same order.

#### SC-j3t2 — Invalid ID in a filter

An ID filter contains a corrupted global ID or an ID of another type. The field returns a GraphQL
contract error before the SQL read and does not interpret the payload as an internal identifier.

### BR-c4q7 — Public filters and sorting use a safe allowlist

The generated `where` contract must accept only `id`, `provider`, `mimeType`, `ext`, `sizeBytes`,
`originalName`, `width`, `height`, `durationMs`, `mediaType`, `processingStatus`, `isProcessed`,
`createdAt`, `updatedAt` and the related `usage.count`. `orderBy` must accept only `id`, `provider`,
`mimeType`, `ext`, `sizeBytes`, `originalName`, `width`, `height`, `durationMs`, `mediaType`,
`processingStatus`, `isProcessed`, `createdAt`, and `updatedAt`. The fields `assetGroupId`, `url`,
`previewFileId`, `thumbhash`, `processingError`, `sourceUrl`, `idempotencyKey`, and `meta` must not
be available for filtering or sorting, since they allow probing internal identities, sensitive
values, or opaque JSON. The schema must reject requests using these fields before SQL.

#### SC-t2v6 — Filtering by safe fields

An administrator filters active Files by provider, media type, and creation time. The query is
applied within the project scope and returns consistent edges and totalCount.

#### SC-b8n5 — Attempt to filter by idempotency key

The client passes `where.idempotencyKey` or sorting by `meta`. GraphQL rejects the selection before
SQL and does not allow confirming the presence of an internal value.

### BR-v8e2 — `files` uses bounded Relay pagination

The field must support the forward pair `first`/`after` and the backward pair `last`/`before`.
Simultaneous `first` and `last`, `after` with backward pagination, `before` with forward pagination,
a negative or zero size, and a cursor of an unsupported format or of another effective scope must
fail with a GraphQL error with `extensions.code: BAD_USER_INPUT`. Omitting both sizes must fail with
the same code. A size greater than 100 must fail with the error
`extensions.code: PAGE_SIZE_TOO_LARGE`; the field must not silently truncate the page.

#### SC-y4c9 — First and next pages

The accessible set has more than 20 files. A query with `first: 20` returns at most 20 edges,
correct boundaries, and continuation flags. A query with `first` and the returned `after` continues
from the cursor position without repeating or skipping elements of an unchanged set.

#### SC-k2q8 — Backward page

A query with `last` and a valid `before` returns the preceding elements in the same canonical order;
`startCursor`, `endCursor`, `hasPreviousPage`, and `hasNextPage` describe the page actually
returned.

#### SC-a9f5 — Invalid pagination arguments

An administrator passes `first` and `last` together, or a size greater than 100. The first request
fails with `BAD_USER_INPUT`, the second with `PAGE_SIZE_TOO_LARGE`; neither returns a partial
connection or reads an unbounded set.

#### SC-m7d3 — Cursor of another project

An administrator passes a cursor issued for another project, lifecycle state, filter, sort, or
authorization scope. The field fails the request with `BAD_USER_INPUT`, does not start reading from
the beginning, and does not expose the previous `totalCount`.

### BR-b6s1 — The connection has a consistent Relay read contract

Each edge must contain an opaque cursor and a non-null `File` according to the common read model
contract. `totalCount` must denote the size of the full set after tenant, lifecycle, and `where`,
but before the boundaries of the current page. Without `orderBy`, files must be sorted by
`createdAt` descending and then by `File.id` descending. The cursor must be bound to the effective
tenant, authorization, lifecycle, filter, and sort, and define a keyset position rather than an
offset.

#### SC-h5u8 — Empty connection contract

The effective filter finds no files. The field returns empty `edges`, a zero `totalCount`, both
continuation flags `false`, and both boundary cursors `null`.

#### SC-e1p6 — Default order with equal dates

Several files have the same `createdAt`. The response orders them by the global stable `File`
identity descending; a repeated query of an unchanged set yields the same order and cursors.

#### SC-w3g7 — The set changes between pages

After the first page, a file beyond the cursor boundary is created, and another file is deleted or
stops matching the filter. The next page is computed by keyset position: an inaccessible record is
not returned, a new one may appear according to its position, and already returned records with
unchanged keys are not repeated; the response does not promise a cross-request snapshot.

#### SC-r6y2 — A sort field changed between pages

After the first page is returned, the value of a mutable sort field of one File changes so that its
position crosses the cursor. The next page follows the current keyset order and does not promise a
snapshot; the contract explicitly allows skipping or repeating such a changed File, but does not
repeat Files with unchanged keys and does not weaken the tenant scope.

### BR-m9f3 — Null and numeric values have a canonical order

For each nullable sort field, `null` must be placed after non-null values in ascending order and
before them in descending order, as in every other list of the platform, and string comparison must
use a stable binary collation. `sizeBytes` must be compared as a canonical BigInt, even though the
GraphQL filter accepts only values within the `Int` range; going beyond the transport range must be
rejected by GraphQL before the query layer. The cursor must encode normalized values with a
distinguishable `null`, without converting a BigInt to an imprecise Number.

#### SC-p3k8 — Sorting nullable and large size

A page contains Files with `null` and non-null `originalName`, as well as a `sizeBytes` larger than
the safe JavaScript integer. `null` is last in ascending order and first in descending order, the
cursor keeps the exact BigInt, and the next page does not lose its position due to rounding.

### BR-rfm1 — File usage count

The usage.count filter must count local file_back_refs rows. Zero means no references. Type,
dimensions, and processing status must be filtered before pagination and counting within the scope
of the file owner.

#### SC-rfm1 — Checking a combined condition

A file without references passes usage.count = 0. Adding a reference excludes it from the result;
the number of results decreases by one.
