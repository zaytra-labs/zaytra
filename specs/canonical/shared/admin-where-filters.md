---
id: "3i6u"
type: shared
title: "`where` conditions for Admin API lists"
status: verified
owners:
  - service-runtime
related:
  - "[[specs/docs/packages/drizzle-query/index]]"
  - "[[specs/canonical/shared/tenant-isolation]]"
tags:
  - admin
  - graphql
  - query
  - filters
---

## Requirements

### BR-307e — A single relation exists only within the project and without deletion

A condition on a single local relation must treat the relation as existing only if the related row
is found in the project from the trusted context and, when the entity supports deletion, is not
deleted. A relation to a deleted entity, to an entity of another project, and a missing reference
must behave the same: the relation identifier is treated as absent. Relation scope constraints must
not drop an owner row whose related row is not found: the condition `rel.id._is: null` is true for
such a row, and a condition on a relation field in an `_or` branch does not prevent another branch
from selecting the row.

#### SC-307e — Missing, deleted, and foreign folder

The first document has no folder, the second one's folder is deleted, the third references a folder
of another project, and the fourth has an existing folder "Contracts". The condition
`_not: { folder: { id: { _in: ["Contracts"] } } }` returns the first three documents, and the
condition `folder: { id: { _is: null } }` returns them as well. The conditions
`folder: { id: { _in } }` and `folder: { id: { _isNot: null } }` return only the fourth document.

#### SC-livl — A relation scope constraint does not turn the join into an inner join

The document "Report" has no folder, and the document "Lease contract" has a folder named
"Contracts". An `_or` condition made of a folder name containing "contracts" and a document name
containing "report" returns both documents.

### BR-r388 — Negation is true for a false and an undefined condition

The `_not` operator must select a row if the nested condition is false for it or is undefined due to
a missing value or a missing single relation. The field operators `_neq`, `_notIn`, and
`_notContains*` keep comparing without `NULL` values and are not equivalent to `_not`.

#### SC-r388 — Negation includes an empty value

One document has the subtitle "Newest", the second has "Archived", and the third has no subtitle.
The condition `_not: { subtitle: { _containsi: "new" } }` returns the second and third documents,
and the condition `subtitle: { _notContainsi: "new" }` returns only the second.

### BR-4qxl — A user condition does not cancel mandatory constraints

Project constraints, deletion constraints, and other mandatory list conditions must be applied by
the repository and the relation declaration regardless of the `where` argument. A user `where`,
including `_or`, `_not`, and conditions on the same fields, must not widen the selection beyond
them. There must be no default `where` values that are replaced by a user condition.

#### SC-4qxl — Attempt to return deleted rows

The project has a deleted document. Admin passes `_or` with the condition
`deletedAt: { _isNot: null }` and a condition on the deleted document's name. The response does not
contain the deleted document, and `totalCount` does not count it.

### BR-q6j0 — Relations consider only rows of their own project and non-deleted entities

The quantifiers `_some`, `_every`, `_none` of list relations and conditions of single relations must
consider only rows of the project from the trusted context and non-deleted entities. For a relation
through a junction table, the constraint must be applied at every hop, including the final entity. A
row of another project or a deleted entity must neither satisfy `_some` nor violate `_every` and
`_none`.

#### SC-q6j0 — Foreign and deleted relation elements

A version of another project references a document of the current project, and the same document has
a deleted version. Both satisfy a name condition. The condition `versions._some` on this name does
not return the document, and the condition `versions._none` on it returns the document.

### BR-t4zk — An empty quantifier checks that an element exists

The quantifier `_some: {}` must select rows that have at least one counted relation element, and
`_none: {}` rows without such elements. Counted elements are determined by the rules of BR-q6j0.

#### SC-t4zk — With and without versions

The first document has a version, the second has no versions, and the third has only a deleted
version. The condition `versions: { _some: {} }` returns the first document, and the condition
`versions: { _none: {} }` returns the second and third.

### BR-d09r — Condition complexity is limited before the query runs

The service must reject a `where` that has more than 100 field conditions, more than 100 values in a
single `_in` or `_notIn`, more than 50 logical nodes `_and`, `_or`, `_not`, or logical node nesting
deeper than 6, as well as relation subqueries deeper than 5 levels. The rejection must be returned
as a validation error before SQL runs. The limit values must be available to Admin without depending
on the database layer.

#### SC-d09r — Too many conditions

Admin passes a `where` with 101 field conditions. The query fails with a validation error, and SQL
is not executed.

#### SC-goiw — Value list too long

Admin passes an `_in` of 101 identifiers. The query fails with a validation error before SQL runs.

#### SC-noii — Too many or too deeply nested logical nodes

Admin passes a `where` with 51 `_or` nodes or with seven nested `_and`. Each such query fails with a
validation error before SQL runs.

### BR-mqc7 — Filtering runs before pagination and does not duplicate rows

`where` conditions, including relation conditions, must be applied before pagination and before
counting `totalCount`. A relation with several matching elements must not repeat the owner row in
the response.

#### SC-mqc7 — Several matching versions

A document has three versions larger than 100, and there are 25 matching documents in total. The
first page of size 20 contains 20 distinct documents, the second the remaining 5, and `totalCount`
is 25 on both pages.
