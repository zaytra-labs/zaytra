---
tags:
  - drizzle-query
  - joins
  - relations
  - nested-paths
related:
  - drizzle-query/index
  - drizzle-query/query-builder
  - drizzle-query/filters
---

# Automatic joins

Define relationships once and use nested paths everywhere.

## Overview

`@zaytra/drizzle-query` supports automatic join resolution. You define relationships in the query
builder, then use nested paths in `select`, `where`, and `order` — joins are added automatically.

## Defining Joins

### Basic Join

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";

// First, create query for the related table
const addressQuery = createQuery(addresses, {
  id: field(addresses.id),
  street: field(addresses.street),
  city: field(addresses.city),
  country: field(addresses.country),
});

// Then, define the join in the parent query
const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  email: field(users.email),
  // Join via foreign key
  address: field(users.addressId).leftJoin(addressQuery, addresses.id),
});
```

### Join Types

```typescript
// LEFT JOIN (most common) - returns row even if no match
field(users.addressId).leftJoin(addressQuery, addresses.id);
// SQL: LEFT JOIN addresses ON users.address_id = addresses.id

// INNER JOIN - only returns rows with matches
field(users.addressId).innerJoin(addressQuery, addresses.id);
// SQL: INNER JOIN addresses ON users.address_id = addresses.id

// RIGHT JOIN - returns all from right table
field(users.addressId).rightJoin(addressQuery, addresses.id);
// SQL: RIGHT JOIN addresses ON users.address_id = addresses.id

// FULL JOIN - returns all from both tables
field(users.addressId).fullJoin(addressQuery, addresses.id);
// SQL: FULL OUTER JOIN addresses ON users.address_id = addresses.id
```

### Multiple Joins

```typescript
const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  // Multiple joins
  address: field(users.addressId).leftJoin(addressQuery, addresses.id),
  organization: field(users.orgId).leftJoin(orgQuery, organizations.id),
  role: field(users.roleId).innerJoin(roleQuery, roles.id),
});
```

### Nested Joins (Multi-level)

```typescript
// Country query
const countryQuery = createQuery(countries, {
  id: field(countries.id),
  name: field(countries.name),
  code: field(countries.code),
});

// Address with country
const addressQuery = createQuery(addresses, {
  id: field(addresses.id),
  city: field(addresses.city),
  country: field(addresses.countryId).leftJoin(countryQuery, countries.id),
});

// User with address (which has country)
const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  address: field(users.addressId).leftJoin(addressQuery, addresses.id),
});

// Now you can query 3 levels deep
await usersQuery.execute(db, {
  select: ["id", "name", "address.city", "address.country.name"],
  where: { address: { country: { code: "US" } } },
});
```

## Using Nested Paths

### In Select

```typescript
const results = await usersQuery.execute(db, {
  select: ["id", "name", "address.street", "address.city", "address.country"],
});

// Result type:
// {
//   id: string;
//   name: string;
//   address: {
//     street: string;
//     city: string;
//     country: string;
//   };
// }
```

### In Where

```typescript
// Filter by nested field
await usersQuery.execute(db, {
  where: {
    address: { country: "US" },
  },
});

// Complex nested filter
await usersQuery.execute(db, {
  where: {
    address: {
      country: { _in: ["US", "CA"] },
      city: { _containsi: "new" },
    },
  },
});

// Combined with top-level
await usersQuery.execute(db, {
  where: {
    status: "active",
    address: { country: "US" },
  },
});
```

### In Order

```typescript
// Sort by nested field
await usersQuery.execute(db, {
  order: [
    { field: "address.country", direction: "asc" },
    { field: "address.city", direction: "asc" },
    { field: "name", direction: "asc" },
  ],
});
```

## Full example

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";

// Define all related queries
const folderQuery = createQuery(folders, {
  id: field(folders.id),
  name: field(folders.name),
  slug: field(folders.slug),
});

const authorQuery = createQuery(authors, {
  id: field(authors.id),
  name: field(authors.name),
  avatar: field(authors.avatar),
});

const translationQuery = createQuery(translations, {
  id: field(translations.id),
  locale: field(translations.locale),
  value: field(translations.value),
});

// Main document query with joins
const documentsQuery = createQuery(documents, {
  id: field(documents.id),
  code: field(documents.code),
  duration: field(documents.duration),
  status: field(documents.status),
  // Joins
  folder: field(documents.folderId).leftJoin(folderQuery, folders.id),
  author: field(documents.authorId).leftJoin(authorQuery, authors.id),
  title: field(documents.id).leftJoin(translationQuery, translations.entityId),
}).defaultOrder({ field: "createdAt", direction: "desc" });

// Complex query using all features
const results = await documentsQuery.execute(db, {
  select: ["id", "code", "duration", "folder.name", "folder.slug", "author.name", "title.value"],
  where: {
    status: "active",
    duration: { _gte: 10, _lte: 100 },
    folder: { slug: { _in: ["engineering", "accounting"] } },
    author: { name: { _isNot: null } },
  },
  order: [
    { field: "folder.name", direction: "asc" },
    { field: "duration", direction: "desc" },
  ],
  limit: 20,
});
```

### Single relation scope

The third argument of a JOIN method sets the relation scope: additional `on` correlation pairs
(target field → owner field) and a trusted `where` condition on the target fields. The service
defines their contents, including project and soft-delete constraints; the package knows nothing
about projects or deletion.

```typescript
const documentsQuery = createQuery(documentListView).extend({
  primaryFolder: field(documentListView.primaryFolderId).leftJoin(folderQuery, folder.id, {
    on: { projectId: "projectId" },
    where: { deletedAt: { _is: null } },
  }),
});
// LEFT JOIN folder AS t1 ON (t0.primary_folder_id = t1.id
//   AND t0.project_id = t1.project_id AND t1.deleted_at IS NULL)
```

- The pairs and the condition are written into `ON`, not `WHERE`. A row of another project or a
  deleted row yields `NULL` in the target fields just like a missing reference, and the `LEFT JOIN`
  does not turn into an inner join.
- The same `ON` is used by every path that adds the JOIN: `where`, `order`, `select`, `count`,
  cursor pagination and JOINs inside `hasMany` subqueries.
- The scope `where` allows target fields, `_and` / `_or` / `_not` and the target's one-to-many
  relation quantifiers. Nested single relations and subquery descriptors (`_exists`,
  `_in: subquery`) are rejected: `ON` cannot reference tables joined later.
- The target query's mappers are applied to the scope `where`. The condition is copied and frozen at
  declaration; the `on` and `where` fields are validated on the first use of the relation.
- The scope is part of the cursor filter hash.

Entity selection operators for an optional relation are built from a positive predicate:

| Operator   | where                                     |
| ---------- | ----------------------------------------- |
| Is one of  | `{ rel: { id: { _in: ids } } }`           |
| Not one of | `{ _not: { rel: { id: { _in: ids } } } }` |
| Is set     | `{ rel: { id: { _isNot: null } } }`       |
| Is not set | `{ rel: { id: { _is: null } } }`          |

`_not` compiles to `(…) IS NOT TRUE`, so "Not one of" includes a missing relation, a relation to a
deleted entity and a relation to an entity of another project.

## Join Resolution

Joins are resolved automatically based on usage:

```typescript
// Only folder join is added
await documentsQuery.execute(db, {
  select: ["id", "folder.name"],
});
// SQL: SELECT id, folders.name FROM documents LEFT JOIN folders ON ...

// Both folder and author joins added
await documentsQuery.execute(db, {
  where: { folder: { slug: "engineering" } },
  order: [{ field: "author.name", direction: "asc" }],
});
// SQL: ... LEFT JOIN folders ON ... LEFT JOIN authors ON ...
```

## One-to-Many Relationships

For a one-to-many relationship, define the join on the "many" side:

```typescript
// Worklog lines belong to worklog
const worklogLinesQuery = createQuery(worklogLines, {
  id: field(worklogLines.id),
  points: field(worklogLines.points),
  duration: field(worklogLines.duration),
  // Join to parent worklog
  worklog: field(worklogLines.worklogId).leftJoin(worklogQuery, worklogs.id),
  // Join to document
  document: field(worklogLines.documentId).leftJoin(documentQuery, documents.id),
});

// Query items with order and document info
await worklogLinesQuery.execute(db, {
  select: ["id", "points", "worklog.status", "document.code", "document.title.value"],
  where: {
    worklog: { status: "completed" },
  },
});
```

## Filters on one-to-many relations

A JOIN from the "one" side would multiply the owner's rows, so a one-to-many relation is declared
via `hasMany` and is available only in `where`. It does not appear in `select`, `order`, the field
snapshot or `ObjectSchema`.

```typescript
import { createQuery, field, hasMany } from "@zaytra/drizzle-query";

const documentsQuery = createQuery(documentListView).extend({
  primaryFolder: field(documentListView.primaryFolderId).leftJoin(folderQuery, folder.id),
  versions: hasMany(() => versionQuery, {
    // target field → owner field; projectId keeps the subquery within the tenant
    on: { documentId: "id", projectId: "projectId" },
    // trusted condition, always added to the subquery
    where: { deletedAt: { _is: null } },
  }),
});

await documentsQuery.execute(db, {
  where: {
    projectId: { _eq: projectId },
    primaryFolder: { name: { _containsi: "archive" } },
    versions: { _some: { duration: { durationMs: { _gt: 100 } } } },
  },
});
```

`extend()` adds fields to a query created from all columns of a table or view; a duplicate field
name is rejected. The `hasMany` target can be passed as a builder or as a function for circular
relations.

| Quantifier | SQL                                     | Meaning                                          |
| ---------- | --------------------------------------- | ------------------------------------------------ |
| `_some`    | `EXISTS (… AND cond)`                   | at least one row satisfies the condition         |
| `_none`    | `NOT EXISTS (… AND cond)`               | no row satisfies the condition                   |
| `_every`   | `NOT EXISTS (… AND (cond) IS NOT TRUE)` | all rows satisfy it; true when there are no rows |

- The subquery is correlated with all `on` pairs and with the current scope: inside a JOIN path the
  correlation uses the JOIN alias.
- `_every` treats a row whose condition is `NULL` as a violation, including because of a missing
  LEFT JOIN row.
- `_some: {}` checks that rows exist, `_none: {}` that none exist, `_every: {}` adds no condition.
  Several quantifiers in one object are combined with AND; `null` is skipped.
- Inside a quantifier the target query's mappers, JOINs and relations apply; relations can be
  nested.
- Each relation increases the subquery depth and is limited by `maxSubqueryDepth` (default
  `MAX_SUBQUERY_DEPTH` = 5).
- Quantifiers take part in `count`, Relay, cursor pagination, batches and the cursor filter hash.
- `on` fields are validated when the relation is used: the target field and the owner field must be
  local scalar fields.

## Self-Referential Joins

```typescript
const folderQuery = createQuery(folders, {
  id: field(folders.id),
  name: field(folders.name),
  // Self-reference to parent
  parent: field(folders.parentId).leftJoin(
    () => folderQuery, // Use factory to avoid circular reference
    folders.id,
  ),
});

await folderQuery.execute(db, {
  select: ["id", "name", "parent.name"],
  where: { parent: { name: "Engineering" } },
});
```

## Type safety

Nested paths are fully type-safe:

```typescript
// Type error: 'address' doesn't have 'foo' field
await usersQuery.execute(db, {
  select: ["address.foo"], // Error!
});

// Type error: can't filter on non-existent nested field
await usersQuery.execute(db, {
  where: { address: { nonexistent: "value" } }, // Error!
});

// Type error: can't order by non-existent path
await usersQuery.execute(db, {
  order: [{ field: "address.unknown", direction: "asc" }], // Error!
});
```

## Related documentation

- [[specs/docs/packages/drizzle-query/index]] — Package overview
- [[specs/docs/packages/drizzle-query/query-builder]] — Query builder configuration
- [[specs/docs/packages/drizzle-query/filters]] — Filter operators for nested fields
- [[specs/docs/packages/drizzle-query/views]] — Joining tables to views
