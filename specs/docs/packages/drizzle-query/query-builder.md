---
tags:
  - drizzle-query
  - query-builder
  - fluent-api
  - immutable
related:
  - drizzle-query/index
  - drizzle-query/filters
  - drizzle-query/joins
---

# FluentQueryBuilder

Immutable query builder with configuration and execution methods.

## Overview

`FluentQueryBuilder` is the main class for building queries. It provides a fluent, immutable API
where each configuration method returns a new builder instance.

## Creating a Query Builder

### Auto-discover Columns

```typescript
import { createQuery } from "@zaytra/drizzle-query";

// Automatically discovers all columns from the table schema
const usersQuery = createQuery(users);
```

### Define Specific Fields

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";

const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  email: field(users.email),
  createdAt: field(users.createdAt),
});
```

### With Joins

```typescript
const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  address: field(users.addressId).leftJoin(addressQuery, addresses.id),
  organization: field(users.orgId).leftJoin(orgQuery, organizations.id),
});
```

## Configuration Methods

All configuration methods are **immutable**: they return a new builder instance:

```typescript
const base = createQuery(users);
const configured = base
  .defaultOrder({ field: "createdAt", direction: "desc" })
  .defaultLimit(20)
  .maxLimit(100);

// base and configured are separate instances
```

### defaultOrder()

Set the default sort, used when no sort is specified:

```typescript
const query = createQuery(documents).defaultOrder({ field: "createdAt", direction: "desc" });

// Multiple default worklogs
const query = createQuery(documents).defaultOrder([
  { field: "featured", direction: "desc" },
  { field: "createdAt", direction: "desc" },
]);
```

### defaultLimit()

Set the default limit, used when no limit is specified:

```typescript
const query = createQuery(documents).defaultLimit(20);

// Without limit in execute, returns 20 results
await query.execute(db, { where: { status: "active" } });
```

### maxLimit()

Set the maximum allowed limit:

```typescript
const query = createQuery(documents).maxLimit(100);

// Throws MaxLimitExceededError if limit > 100
await query.execute(db, { limit: 200 }); // Error!
```

### defaultSelect()

Set the fields selected by default:

```typescript
const query = createQuery(users).defaultSelect(["id", "name", "email"]);

// Without select in execute, returns only these fields
await query.execute(db, { where: { status: "active" } });
```

### include()

Always include certain fields (even if they are not in select):

```typescript
const query = createQuery(documents).include(["id", "projectId"]);

// id and projectId always returned regardless of select
await query.execute(db, {
  select: ["name", "duration"], // Also includes id, projectId
});
```

### exclude()

Never return certain fields:

```typescript
const query = createQuery(users).exclude(["password", "passwordHash", "salt"]);

// These fields are never returned
await query.execute(db, {
  select: ["*"], // password, passwordHash, salt excluded
});
```

There is no `defaultWhere()` method: a default value would be replaced by the user's `where`, and
combining them with AND would make it a non-removable condition. Mandatory constraints (project,
soft delete) are set in the repository, in the `where` of a `hasMany` relation and in the scope of a
single relation.

### Chaining Configuration

```typescript
const documentsQuery = createQuery(documents)
  .defaultOrder({ field: "createdAt", direction: "desc" })
  .defaultLimit(20)
  .maxLimit(100)
  .defaultSelect(["id", "title", "duration", "status"])
  .include(["id", "projectId"])
  .exclude(["internalNotes"]);
```

## Executing Queries

### execute()

Execute the query and return the results:

```typescript
const results = await query.execute(db, {
  where: { status: "active", duration: { _gte: 10 } },
  order: [{ field: "duration", direction: "asc" }],
  select: ["id", "title", "duration"],
  limit: 10,
  offset: 0,
});
```

### ExecuteOptions

```typescript
interface ExecuteOptions<TFields> {
  where?: WhereInput<TFields>; // Filter conditions
  order?: OrderInput<TFields>[]; // Ordering
  select?: Array<keyof TFields>; // Fields to return
  limit?: number; // Max results
  offset?: number; // Skip results
}
```

### getSql()

Get the SQL without executing it (for debugging):

```typescript
const sql = query.getSql({
  where: { status: "active" },
  limit: 10,
});

console.log(sql.toQuery());
// { sql: "SELECT ... FROM documents WHERE ...", params: ["active"] }
```

### count()

Get the total number of records matching the filters:

```typescript
const total = await query.count(db, {
  where: { status: "active" },
});
// Returns: 42
```

### exists()

Check whether there are records matching the conditions:

```typescript
const hasActive = await query.exists(db, {
  where: { status: "active" },
});
// Returns: true | false
```

### findFirst()

Get the first matching record:

```typescript
const document = await query.findFirst(db, {
  where: { code: "ABC123" },
});
// Returns: Document | null
```

### findFirstOrThrow()

Get the first matching record or throw an error:

```typescript
const document = await query.findFirstOrThrow(db, {
  where: { code: "ABC123" },
});
// Returns: Document
// Throws: NotFoundError if no match
```

## Full example

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";

// Define query builder
const documentsQuery = createQuery(documents, {
  id: field(documents.id),
  title: field(documents.title),
  duration: field(documents.duration),
  status: field(documents.status),
  createdAt: field(documents.createdAt),
  folder: field(documents.folderId).leftJoin(folderQuery, folders.id),
})
  .defaultOrder({ field: "createdAt", direction: "desc" })
  .defaultLimit(20)
  .maxLimit(100)
  .include(["id"]);

// Execute query
const results = await documentsQuery.execute(db, {
  where: {
    status: "active",
    duration: { _gte: 10, _lte: 100 },
    folder: { name: { _contains: "engineering" } },
  },
  order: [{ field: "duration", direction: "asc" }],
  select: ["id", "title", "duration", "folder.name"],
  limit: 10,
});

// Get count
const total = await documentsQuery.count(db, {
  where: { status: "active" },
});

// Check existence
const hasExtensive = await documentsQuery.exists(db, {
  where: { duration: { _gte: 1000 } },
});
```

## Immutability

The builder is immutable: each method returns a new instance:

```typescript
const base = createQuery(documents);
const withLimit = base.maxLimit(100);
const withOrder = withLimit.defaultOrder({ field: "id", direction: "asc" });

// All three are independent instances
console.log(base === withLimit); // false
console.log(withLimit === withOrder); // false

// Original is unchanged
await base.execute(db, { limit: 200 }); // Works (no maxLimit on base)
await withLimit.execute(db, { limit: 200 }); // Throws MaxLimitExceededError
```

## Caching

`FluentQueryBuilder` caches internal `ObjectSchema` and `QueryBuilder` instances for performance.
The cache is automatically invalidated when configuration changes.

## Error handling

```typescript
import { MaxLimitExceededError, InvalidFieldError } from "@zaytra/drizzle-query";

try {
  await query.execute(db, { limit: 1000 }); // maxLimit is 100
} catch (error) {
  if (error instanceof MaxLimitExceededError) {
    console.log(`Limit ${error.requested} exceeds max ${error.maxLimit}`);
  }
}

try {
  await query.execute(db, { select: ["nonexistent"] });
} catch (error) {
  if (error instanceof InvalidFieldError) {
    console.log(`Field "${error.field}" not found`);
  }
}
```

## Related documentation

- [[specs/docs/packages/drizzle-query/index]] — Package overview
- [[specs/docs/packages/drizzle-query/filters]] — Filter operators
- [[specs/docs/packages/drizzle-query/joins]] — Automatic joins
- [[specs/docs/packages/drizzle-query/cursor-pagination]] — Cursor-based pagination
