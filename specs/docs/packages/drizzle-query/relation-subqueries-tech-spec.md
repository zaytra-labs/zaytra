---
tags:
  - drizzle-query
  - technical-design
  - subqueries
---

# Runtime query composition through subqueries

Status: technical design for discussion. The described API is proposed for implementation. Date:
2026-09-09.

## Problem and solution

Add the ability to pass one existing query as a subquery into a runtime condition of another query.
The field declaration of the outer query does not depend on which subqueries a particular call uses.

The library already supports attaching a query via
`field(sourceColumn).leftJoin(targetQuery, targetColumn)` and the other JOIN methods. This
infrastructure keeps describing the available fields and JOINs. A runtime subquery uses existing
queries, their schemas, filters and mappers. No new fields, `.relations()` or `field().exists()` are
introduced.

Declarative one-to-many relations for client filters were added later as `hasMany` on top of the
same EXISTS infrastructure:
[[specs/docs/packages/drizzle-query/joins#Filters on one-to-many relations]].

The solution consists of a typed subquery descriptor and runtime filter operators. The descriptor
stores the source and parameters, does not execute SQL and does not modify the query. The final SQL
is assembled during `execute`, `count` or `getSql` of the outer query.

## Implementation scope

In scope:

- a subquery with a single selected column for `_in` / `_notIn`;
- `_exists` / `_notExists` at the `where` object level;
- explicit runtime correlation with the outer query;
- nested subqueries and existing JOINs inside subqueries;
- SELECT, COUNT, Relay and regular cursor pagination;
- typing, alias scopes, mappers and cursor filter identity.

Out of scope: scalar aggregate subqueries, CTEs, LATERAL, subqueries in sorting or output fields.
The GraphQL client does not pass a query builder or SQL: the subquery is assembled in the repository
from trusted declarations and validated input values.

## Runtime API

All examples show the designed API. The names of the new methods are fixed by this design.

### IN with a subquery

The query declarations are ordinary, with no relation registered between them:

```typescript
const documentsQuery = createQuery(documentListView);
const collectionItemsQuery = createQuery(collectionItem);
```

The subquery is added to a specific call:

```typescript
const membership = collectionItemsQuery.subquery({
  select: "documentId",
  where: {
    projectId: { _eq: trustedProjectId },
    collectionId: { _in: collectionIds },
  },
});

const where = {
  _and: [
    { projectId: { _eq: trustedProjectId } },
    { locale: { _eq: locale } },
    { deletedAt: { _is: null } },
    { id: { _notIn: membership } },
  ],
} satisfies InferExecuteOptions<typeof documentsQuery>["where"];

const [items, totalCount] = await Promise.all([
  documentsQuery.execute(db, { where, limit: 20 }),
  documentsQuery.count(db, { where }),
]);
```

Resulting SQL shape:

```sql
SELECT p.*
FROM documents.document_list_view AS p
WHERE p.project_id = $1
  AND p.locale = $2
  AND p.deleted_at IS NULL
  AND p.id NOT IN (
    SELECT ci.document_id
    FROM documents.collection_item AS ci
    WHERE ci.project_id = $3
      AND ci.collection_id IN ($4, $5)
  )
LIMIT $6 OFFSET $7
```

The size of the SQL parameter list depends on the number of selected collections, not on the number
of their documents. There is no separate query returning membership to the application.

`subquery({ select, where })` returns an immutable typed descriptor. `select` is exactly one
available scalar path, including a path through an existing JOIN. A missing, composite or
multi-column select for `_in` is rejected. The type of the selected value must be compatible with
the outer field.

The existing `_in` / `_notIn` accept an array of values or a `SubqueryDescriptor<Value>`. No new
operator names are introduced for IN. The descriptor is recognized by an internal marker while the
query is prepared for execution, before array elements are mapped and the operator is validated. The
same preparation is used in execute, count and getSql.

```typescript
type RuntimeMembershipOperand<InputValue, ColumnValue> =
  InputValue[] | SubqueryDescriptor<ColumnValue>;

// One operator, two value forms:
where: {
  id: {
    _in: documentIds;
  }
}
where: {
  id: {
    _in: collectionItemsQuery.subquery({
      select: "documentId",
      where: { collectionId: { _in: collectionIds } },
    });
  }
}
```

The compiler first checks whether the value is a descriptor, then whether it is an array. An array
goes through the existing handling, including empty arrays; a descriptor is compiled into a
single-column SELECT and passed into SQL IN / NOT IN. Other values are rejected. The existing
array-only validator must not be applied first: it would reject the subquery. A descriptor inside an
array is also rejected; the array is not a mixed list of values and subqueries.

### EXISTS and correlation

For EXISTS, `subquery({ where })` does not require select and compiles as `SELECT 1`. The `_exists`
and `_notExists` operators take a single descriptor. Several subqueries are combined with the
existing `_and` / `_or` / `_not`.

A reference to an outer scalar path is created by `outerQuery.ref(path)`. It contains no SQL alias
and does not add a field to the declaration. The relationship is set while building the subquery via
`correlate`:

```typescript
const membership = collectionItemsQuery.subquery({
  correlate: {
    documentId: documentsQuery.ref("id"),
    projectId: documentsQuery.ref("projectId"),
  },
  where: {
    collectionId: { _in: collectionIds },
  },
});

await documentsQuery.execute(db, {
  where: {
    _and: [{ projectId: { _eq: trustedProjectId } }, { _notExists: membership }],
  },
});
```

Here `correlate` maps local scalar paths of the child query to references to the immediate outer
query. All pairs compile to SQL `=` and are combined with the inner `where` via AND. An input `_or`
cannot cancel the correlation.

```sql
NOT EXISTS (
  SELECT 1 FROM documents.collection_item AS ci
  WHERE ci.document_id = p.id
    AND ci.project_id = p.project_id
    AND ci.collection_id IN ($1, $2)
)
```

An empty `correlate` is allowed: EXISTS may be uncorrelated. In the first implementation,
correlation uses only local scalar fields of the immediate sources; a path through a JOIN in the
correlation and a reference to an ancestor several levels up are rejected. The subquery's regular
filter and select may still use existing JOINs.

The immediate parent is the query that owns the SQL SELECT containing the subquery. Following a JOIN
field inside `where` changes the schema for local fields and mappers, but does not create a new
SELECT and does not change the parent for `ref`. So a subquery inside
`{ folder: { _exists: descriptor } }` may reference local fields of the root query of that SQL
scope. `folderQuery.ref("id")` in such a place is rejected: a JOIN source does not become a parent.
No automatic correlation with the folder is added. This restriction is the same for `_exists`,
`_notExists` and subqueries in `_in` / `_notIn` of JOIN fields. When entering a nested subquery, the
query of that subquery becomes the parent of the next level. Logical `_and` / `_or` / `_not` do not
change the parent.

`ref` is a typed reference to the outer query's schema and a field path. At compile time it is
resolved relative to the immediate parent. For a self-reference, the parent scope is used even if
the parent and the child are based on the same declaration. A reference to another query that is not
in the parent role fails with an error. Fluent settings of one schema preserve the source identity;
a different field declaration creates a separate identity. It is not a reference to a global table
name or a ready-made alias.

## Semantics

| Case                             | Result                                                   |
| -------------------------------- | -------------------------------------------------------- |
| `_exists: subquery`              | The inner query has at least one row                     |
| `_notExists: subquery`           | The inner query returned no rows                         |
| EXISTS with an empty where       | Checks the whole source, taking correlation into account |
| IN with an empty result          | False                                                    |
| NOT IN with an empty result      | True                                                     |
| Duplicates inside the subquery   | Do not multiply outer rows                               |
| NULL in the IN / NOT IN result   | Regular SQL three-valued logic, no hidden NULL removal   |
| No subquery in the runtime where | The query runs without it                                |
| Operator is null or undefined    | The operator is skipped per the existing rules           |

`_notIn` is not automatically replaced with NOT EXISTS: their semantics differ with NULL. To check
for absence of membership, `_notExists` is preferred; `_notIn` is suitable for a known non-null
`collectionItem.documentId`. Nullable types are preserved in the descriptor. Scalar subqueries that
require exactly one row are not supported by this API.

The application normalizer state `kind: "empty"` stays a false outer condition. It must not be
replaced with NOT EXISTS over a known empty inner result: that is true. The application meaning of a
missing, invalid or empty scope is defined by the repository.

## Types and API boundary

`SubqueryDescriptor<Value>` and `OuterFieldRef<Value>` are introduced with an internal marker that
cannot be produced by a plain GraphQL/JSON object. The descriptor copies the input structures and
keeps a reference to the immutable query declaration. It does not accept an executor or a Promise.

The existing serializable filter type keeps its purpose. The internal runtime type extends the `_in`
/ `_notIn` values with descriptors and adds `_exists` / `_notExists` recursively, including logical
nodes and JOIN filters. `ExecuteOptions`, Count and cursor inputs use the runtime type; the GraphQL
generator uses only the public serializable operators. In GraphQL, `_in` / `_notIn` remain lists of
values; the descriptor is available only to the internal runtime API. GraphQL resolver argument
types are not inferred automatically from the extended runtime input without extracting the public
part.

Typing checks:

- that the select and ref fields exist, including user renames;
- a single column for IN, no select requirement for EXISTS;
- type compatibility of the outer field and the subquery value;
- type compatibility of correlation pairs, preserving nullability information;
- availability of the existing child where and JOINs;
- that the output field, sort and select types of the outer query are unchanged.

### Field type metadata

The current `FilterValue` uses the generic `ScalarValue`, so column compatibility requires passing
the type metadata of specific fields into runtime filters. Preserving it starts in
`builder/helpers.ts`: the current `field()` returns a `FieldBuilder` without generic parameters and
stores only the column name as a string. The original type cannot be recovered from such a
definition.

`FieldBuilder`, a simple field definition and a JOIN definition must keep in their generic
parameters the type of the source column or `SQL.Aliased<Value>`, nullability information, the field
types of the target query and the JOIN kind. Automatic field declaration in `createQuery(table)` /
`createQuery(view)` passes the same metadata. The type inference chain goes through
`FluentFieldsDef`, `FluentQueryBuilderLike`, `FluentQueryBuilder` and the inference utilities up to
the selected descriptor path, `OuterFieldRef` and the runtime filter. Fluent settings do not erase
these parameters.

Types are resolved from the query's field definitions, not by matching the path name against a key
of `table.$inferSelect`. For example, `documentKey: field(documents.id)` keeps the type of
`documents.id` under the name `documentKey`; a path through a JOIN gets its type from the target
query. Nullability information accounts for both the column itself and the possibly missing side of
an active outer JOIN. A non-null column on the right side of a LEFT JOIN yields a nullable value for
the selected path.

The column value type for IN and correlation is separate from the filter input value type before
mapping: a mapper may accept a value in a different representation. The descriptor check uses the
column metadata; adding this metadata does not by itself narrow the existing serializable input and
does not change the execute result type. Compatibility must not be faked by casting to any or
unknown. If the original declaration has no concrete type, it must be refined before the field is
used in a typed subquery.

## Assembly and reuse of the infrastructure

Paths below are relative to `packages/drizzle-query/src/`.

| File                                                                                       | Change                                                                                                                                   |
| ------------------------------------------------------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| `builder/helpers.ts`                                                                       | Generic column metadata in field, simple fields and JOINs; preserving nullability information and the JOIN kind                          |
| `builder/fluent-query-builder.ts`                                                          | subquery/ref methods, snapshot of effective parameters, passing metadata of automatically declared fields and fluent settings            |
| `types.ts`, `builder/fluent-types.ts`, `infer.ts`                                          | End-to-end type inference for renamed fields and JOIN paths, separating input value and column types, runtime filters and the descriptor |
| `where-transform.ts`                                                                       | Descriptor traversal with its query's mappers, separate handling of field operators and where-object operators                           |
| `builder/where-builder.ts`, `operators.ts`                                                 | Operator classification by schema context, distinguishing array and descriptor for IN, EXISTS handling in root and JOIN filters          |
| `builder/query-builder.ts`                                                                 | Shared predicate preparation for SELECT and COUNT                                                                                        |
| `builder/sql-renderer.ts`                                                                  | Rendering a single-field SELECT or SELECT 1 without pagination                                                                           |
| `builder/join-collector.ts`                                                                | Isolated SQL scopes and resolution of outer references independent of the current JOIN path                                              |
| `builder/pagination-query-builder.ts`, `cursor/base-builder.ts`, `cursor/relay-builder.ts` | Passing prepared runtime predicates, where identity together with input.filters, PageInfo from the applied cursor                        |
| `cursor/helpers.ts`                                                                        | Replacing the Base64 truncation in hashFilters with SHA-256 of the full canonical representation                                         |
| `graphql.ts`, `graphql-codegen.ts`                                                         | Keeping the public operator set without descriptors                                                                                      |

`field()` declarations and JOINs do not get a new mode. Existing schemas, field resolution,
table/view formatting and JOIN assembly are reused in every SQL scope.

Compilation sequence:

1. Resolve the effective where of the outer query; recognize descriptors in the `_in` / `_notIn` and
   `_exists` / `_notExists` operands taking into account the field or where-object context, then
   resolve their inner where.
2. Validate operators, the selected field and that outer references belong to the parent query of
   the SQL scope, regardless of the current JOIN path.
3. Apply each query's mappers to its values.
4. Obtain a normalized tree with subquery and correlation nodes.
5. Allocate a separate SQL scope for each subquery occurrence.
6. Build the inner SQL and insert it into the predicate of the outer SELECT or COUNT.

Parameterized Drizzle SQL nodes are used. User values never become table names, field names or SQL
text. A nested query never calls execute itself.

### Field operators and where-object operators

The current `isFilterObject` treats any non-empty object consisting of keys starting with `_` as a
scalar field filter. This heuristic must not be used to choose between a field filter and a JOIN
filter: `{ folder: { _exists: descriptor } }` and `{ folder: { _or: [...] } }` must be parsed as a
nested where.

The traversal first determines the context from the schema, then checks explicit operator sets:

- a where object allows field names and `_and`, `_or`, `_not`, `_exists`, `_notExists`;
- a scalar field allows the existing comparison operators, including both forms of `_in` / `_notIn`;
  `_exists`, `_notExists` and logical operators are not allowed here;
- for a JOIN field, an object with child field names or where-object operators opens a nested
  context of the target query, even if the object has no regular fields;
- the existing handling of a scalar value or of comparison operators only on a JOIN field stays a
  filter on its source column. Mixing these operators with child fields or where-object operators in
  one object is rejected.

For a JOIN filter with an applied `_exists` / `_notExists`, the declared JOIN is built and the
subquery predicate is added to the WHERE of the same SQL scope. The JOIN kind is preserved. Nested
fields are processed by the target query's mappers, and the descriptor's inner where by the mappers
of the subquery source. The `ref` parent rule remains the SQL scope rule.

`where-transform.ts` and `WhereBuilder` use the same classification. Unknown, mixed or
context-invalid operators are rejected with the node path before SQL. The new where-object operators
are not added to the set of GraphQL scalar operators.

### Subquery settings

`subquery` uses the fields, JOINs and mappers of the source query. The subquery condition is set
only by the descriptor's `where`. Correlation is always added on top of it via AND.

`defaultSelect`, include/exclude, defaultOrder, defaultLimit and maxLimit of the child query are not
applied to the subquery. Its projection is set by select or by the EXISTS operator. Runtime limit,
offset and order are not part of SubqueryOptions in the first implementation. The child query's
public getSql is not used: it renders a paginated result.

### Aliases

Each occurrence of a descriptor gets its own scope, even when the same object is reused. The scope
has a separate JoinCollector; inner JOINs do not end up in the outer SELECT or COUNT. Outer
references are resolved through the parent scope.

Aliases are allocated deterministically within a compilation. A table name and depth alone are not
enough for two subqueries or a self-reference. A shared declaration does not store the aliases and
conditions of a specific call, so parallel execute calls do not mix parameters.

### Mappers

A descriptor is not processed as a scalar value of the outer field. The outer mapper of the id field
does not decode the descriptor and does not transform the rows the DB returns. The inner where is
processed by the child query's mappers; ref and correlate do not go through the value mapper.

Normalization runs exactly once per compilation. Reusing a descriptor in execute/count/getSql does
not change the original values and does not cause double mapping.

### Errors and depth

An unknown subquery operator, a forged descriptor, an invalid select column, an unavailable outer
reference and a cyclic runtime object are rejected before the DB is accessed. Errors contain the
path of the offending node. New operators must not be silently skipped by the existing
`key.startsWith("_")` branch.

`maxSubqueryDepth` has an initial value of 5 and counts subquery nesting. Logical nodes do not
increase the depth. The existing JOIN limit applies separately.

## COUNT and pagination

The same runtime where is passed to the fetch and to count. Both paths use the shared subquery
compiler. COUNT contains no sorting, pagination or seek condition. Cursor fetching adds the seek
predicate via AND to the already prepared filter.

The filter hash must not be built via JSON.stringify of the builder or the SQL. A canonical
projection of the normalized tree is needed: the identity of the schema and its static structure,
the operator type, the selected path, correlation paths and the inner where values. SQL aliases,
functions, the executor and the cursor are not part of this projection. Schema identity is stable
across equivalent constructions and is not based on the object's address in memory.

The effective where and the additional input.filters participate in the identity together;
input.filters cannot hide a change of the subquery. The hash is computed before seek is added.
Changing collectionIds or the operator type leads to filtersChanged and the old cursor being
ignored. PageInfo is computed from the cursor that was actually applied.

### Hash of the full canonical representation

The current `cursor/helpers.ts::hashFilters` encodes JSON in Base64 and keeps only the first and
last eight characters. Such truncation ignores changes in the middle of the filter. Introducing the
canonical tree without replacing this function does not fulfil the cursor contract.

`hashFilters` is replaced with computing SHA-256 over all UTF-8 bytes of the canonical
representation. The cursor stores the full digest as 64 lowercase hexadecimal characters. Truncating
the source text, selectively hashing individual parts and the previous algorithm are not used. The
computation keeps getSql synchronous and works in the runtimes supported by the package.

Before hashing, a single object is built with separate keys `where` and `filters`: the first holds
the canonical projection of the effective normalized where, the second the additional
`input.filters`. Object keys are sorted recursively, array order is preserved, Date is converted to
an ISO string. Nodes skipped by the filter rules are absent from where; meaningful NULL checks are
kept. Functions and descriptors are not serialized as arbitrary objects: the descriptor's normalized
node is used instead.

Source identity includes the name of the DB schema, the table or view, and the static definitions of
fields and JOINs. Identical table names from different DB schemas do not yield the same identity.
Checking that a `ref` belongs to a declaration and a stable source projection for the hash solve
different problems: the hash does not replace the check that an outer reference is available.

The hash is computed over the same prepared tree that is used for SQL, without running mappers
again. Identical declarations and values with a different object key order yield the same hash. A
change of a value inside a subquery is taken into account even when `input.filters`, the length of
the representation, its beginning and its end are unchanged.

SELECT and COUNT remain two SQL queries. A consistent snapshot under concurrent changes is ensured
by the caller through transaction isolation, if required.

## Usage example

The repository declares ordinary queries for documentListView, collectionItem and documentFolder.
During getConnection it creates a descriptor with validated IDs and a trusted projectId, adds it to
where and passes the same condition to Relay execute and count. Neither a collectionItems field nor
a folderAssignments field in documentsQuery is needed for this.

INCLUDE is converted to `_exists`, EXCLUDE to `_notExists`, correlated by documentId and projectId.
Several collectionIds in the inner `_in` mean membership in at least one of the selected
collections. Folder and collection constraints are combined via AND.

Tenant isolation is set by a trusted outer filter and projectId correlation, or by an explicit
trusted filter of the inner query for an uncorrelated IN. DefaultWhere is not protection against
overriding the project. Public meta is converted at the repository boundary.

Pre-fetching all IDs is removed. No data migration, backfill or compatibility branch is needed. A
subquery does not guarantee a specific execution plan; indexes are evaluated from the SQL.

## Dependencies between parts of the solution

Typing of subquery/ref relies on preserving metadata in field, automatic declarations and JOINs. The
shared compiler relies on separating field operators from where-object operators and on the parent
SQL scope rule. Its normalized tree serves as the single input for rendering SELECT/COUNT and for
computing the hash before the seek predicate. Wiring up Documents happens after these parts are
implemented, hashFilters is replaced and the actually applied cursor is handled in regular and Relay
pagination.

## Implementation verification

| Check                                                                                         | Expected result                                                                                     |
| --------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| One documentsQuery with different runtime subqueries                                          | The field declaration does not change                                                               |
| Regular query without a descriptor                                                            | Existing behavior                                                                                   |
| `_in` / `_notIn` with an array and with a descriptor                                          | The matching SQL form is chosen while preparing execution                                           |
| Empty array in `_in` / `_notIn`                                                               | Existing FALSE / TRUE semantics                                                                     |
| Descriptor inside an array or an arbitrary object instead of it                               | Error before SQL                                                                                    |
| execute, count and getSql with one descriptor                                                 | Shared operand recognition logic                                                                    |
| IN/NOT IN, EXISTS/NOT EXISTS                                                                  | Corresponding SQL semantics                                                                         |
| Empty result and nullable column                                                              | Correct three-valued IN/NOT IN logic                                                                |
| Several memberships of one document                                                           | One outer row, correct COUNT                                                                        |
| AND/OR/NOT with subqueries                                                                    | Correct parentheses and mandatory correlation                                                       |
| JOIN filter with only `_exists` / `_notExists` or a logical operator                          | Enters the nested where, builds the declared JOIN; the operator is not applied to the source column |
| `_exists` on a scalar field or a mix of `_eq` and `_exists` on a JOIN field                   | Context error with the node path before SQL                                                         |
| Subquery in a JOIN filter with a ref to the SQL scope's root query                            | Correlation with the root source; JOIN and logical node transitions do not change the parent        |
| Ref to the target JOIN query or to an ancestor through a subquery                             | Unavailable outer reference error                                                                   |
| Self-query and two subqueries of the same table                                               | Separate aliases and correct outer ref                                                              |
| Nested query with JOIN and view                                                               | Correct fields and local JOINs                                                                      |
| Foreign ref or select column                                                                  | Error before SQL                                                                                    |
| Inner defaultLimit/defaultSelect                                                              | Does not limit the subquery result                                                                  |
| Non-idempotent mapper                                                                         | One transformation per compilation                                                                  |
| Mappers of the JOIN field, the inner where and hash computation                               | Each gets only its own values; hashing does not trigger re-mapping                                  |
| Repeated and parallel call with a descriptor                                                  | Immutability, no parameter mixing                                                                   |
| 70,000 memberships                                                                            | No separate ID load, parameter count does not depend on the number of memberships                   |
| Forward/backward pagination and count                                                         | Correct with unchanged data                                                                         |
| Inner where changed with an old cursor                                                        | filtersChanged and correct PageInfo                                                                 |
| Inner ID changed with the same input.filters, length, beginning and end of the representation | Different hash, the old cursor is ignored in both directions                                        |
| Equivalent query and where with a different object key order                                  | Same hash across constructions                                                                      |
| Identical table names in different DB schemas                                                 | Different source identities in the hash                                                             |
| Known canonical representation                                                                | Full SHA-256 digest; neither the beginning nor the end of the Base64 is used as the hash            |
| Incompatible IN or correlate type                                                             | TypeScript error                                                                                    |
| Renamed field, automatic table/view fields, typed SQL.Aliased and fluent settings             | The column type reaches the descriptor and ref without loss or widening to unknown/any              |
| Non-null right-side LEFT JOIN column in the subquery select                                   | The nullable type of the selected value is preserved                                                |
| GraphQL codegen                                                                               | Query objects and the new runtime operators are not published                                       |

SQL checks confirm parameters and scopes; integration checks confirm observable results; type checks
confirm allowed and disallowed calls. During implementation, new checks are run with `yarn zaytra`
according to the project rules. Editing this document does not require running anything.

## Related material

- [[specs/docs/packages/drizzle-query/query-builder]]
- [[specs/docs/packages/drizzle-query/filters]]
- [[specs/docs/packages/drizzle-query/joins]]
- [[specs/docs/packages/drizzle-query/cursor-pagination]]
- [[specs/docs/packages/drizzle-query/types]]
- [Drizzle subquery operators](https://orm.drizzle.team/docs/operators#exists)
