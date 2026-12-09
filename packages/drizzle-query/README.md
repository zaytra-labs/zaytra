# @zaytra/drizzle-query

Type-safe query builder for Drizzle ORM with GraphQL-style filtering, automatic joins, and cursor
pagination.

## Features

- **Type-safe queries** - Full TypeScript inference for select, where, and order fields
- **GraphQL-style filters** - Rich operator support (`$eq`, `$gt`, `$contains`, `$in`, etc.)
- **Automatic joins** - Define relationships once, use nested paths everywhere
- **Cursor pagination** - Stable, efficient pagination with Relay Connection support
- **Immutable builders** - Fluent API with method chaining

## Installation

```bash
npm install @zaytra/drizzle-query
```

**Peer dependency:** `drizzle-orm >= 0.30.0`

## Quick Start

### Basic Query Builder

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";
import { users } from "./schema";

// Create query from table (auto-discovers all columns)
const usersQuery = createQuery(users);

// Or define specific fields
const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  email: field(users.email),
});

// Configure defaults (immutable - returns new instance)
const configuredQuery = usersQuery.defaultOrder("createdAt:desc").defaultLimit(20).maxLimit(100);

// Execute query
const results = await configuredQuery.execute(db, {
  where: { status: "active", name: { $contains: "john" } },
  order: ["name:asc"],
  limit: 10,
});
```

### Automatic Joins with Nested Paths

```typescript
const addressQuery = createQuery(addresses);

const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  // Define join relationship
  address: field(users.addressId).leftJoin(addressQuery, addresses.id),
});

// Use nested paths - joins are added automatically
const results = await usersQuery.execute(db, {
  select: ["id", "name", "address.city", "address.country"],
  where: { address: { country: "US" } },
  order: ["address.city:asc"],
});
```

## Filter Operators

All filter operators are available on any field:

| Operator      | Description                 | Example                                |
| ------------- | --------------------------- | -------------------------------------- |
| `$eq`         | Equal                       | `{ status: { $eq: "active" } }`        |
| `$neq`        | Not equal                   | `{ status: { $neq: "deleted" } }`      |
| `$gt`         | Greater than                | `{ age: { $gt: 18 } }`                 |
| `$gte`        | Greater than or equal       | `{ age: { $gte: 18 } }`                |
| `$lt`         | Less than                   | `{ estimate: { $lt: 100 } }`           |
| `$lte`        | Less than or equal          | `{ estimate: { $lte: 100 } }`          |
| `$in`         | In array                    | `{ status: { $in: ["a", "b"] } }`      |
| `$notIn`      | Not in array                | `{ status: { $notIn: ["x"] } }`        |
| `$is`         | Is null                     | `{ deletedAt: { $is: null } }`         |
| `$isNot`      | Is not null                 | `{ email: { $isNot: null } }`          |
| `$contains`   | Contains (case-sensitive)   | `{ name: { $contains: "john" } }`      |
| `$containsi`  | Contains (case-insensitive) | `{ name: { $containsi: "john" } }`     |
| `$startsWith` | Starts with                 | `{ email: { $startsWith: "admin" } }`  |
| `$endsWith`   | Ends with                   | `{ email: { $endsWith: ".com" } }`     |
| `$between`    | Between range               | `{ estimate: { $between: [10, 50] } }` |

### Logical Operators

```typescript
// AND (implicit - all conditions must match)
{ status: "active", role: "admin" }

// Explicit $and
{ $and: [{ status: "active" }, { role: "admin" }] }

// OR
{ $or: [{ role: "admin" }, { role: "moderator" }] }

// NOT
{ $not: { status: "deleted" } }

// Combined
{
  status: "active",
  $or: [
    { role: "admin" },
    { permissions: { $contains: "write" } }
  ]
}
```

## Cursor Pagination

Stable, efficient keyset pagination with support for multi-field sorting and nested paths.

### Relay-style (first/after, last/before)

```typescript
import { createSchema } from "@zaytra/drizzle-query";
import { createRelayBuilder } from "@zaytra/drizzle-query/cursor";

// Define schema with joins
const tasksSchema = createSchema({
  table: tasks,
  tableName: "tasks",
  fields: {
    id: { column: "id" },
    handle: { column: "handle" },
    estimate: { column: "estimate" },
    translation: {
      column: "id",
      join: {
        schema: () => translationsSchema,
        column: "entityId",
      },
    },
  },
});

const tasksPagination = createRelayBuilder(tasksSchema, {
  cursorType: "task",
  tieBreaker: "id",
});

// Forward pagination
const firstPage = await tasksPagination.query(db, {
  first: 10,
  orderBy: [{ field: "estimate", direction: "desc" }],
  where: { status: "active" },
  select: ["id", "handle", "estimate"],
});

// Next page
const nextPage = await tasksPagination.query(db, {
  first: 10,
  after: firstPage.pageInfo.endCursor,
  orderBy: [{ field: "estimate", direction: "desc" }],
  select: ["id", "handle", "estimate"],
});

// Backward pagination
const prevPage = await tasksPagination.query(db, {
  last: 10,
  before: nextPage.pageInfo.startCursor,
  orderBy: [{ field: "estimate", direction: "desc" }],
  select: ["id", "handle", "estimate"],
});
```

### Sorting by Nested Fields

```typescript
// Sort by joined table field
const page = await tasksPagination.query(db, {
  first: 20,
  orderBy: [{ field: "translation.value", direction: "asc" }],
  select: ["id", "handle", "translation.value"],
});

// Multi-field sort with nested paths
const results = await tasksPagination.query(db, {
  first: 20,
  orderBy: [
    { field: "estimate", direction: "asc" },
    { field: "translation.value", direction: "asc" },
  ],
  select: ["id", "estimate", "translation.value"],
});
```

#### Relay Result

```typescript
type RelayQueryResult<T> = {
  edges: Array<{
    cursor: string;
    node: T;
  }>;
  pageInfo: {
    hasNextPage: boolean;
    hasPreviousPage: boolean;
    startCursor: string | null;
    endCursor: string | null;
  };
  filtersChanged: boolean;
};
```

### Base Cursor (limit/direction/cursor)

```typescript
import { createQuery } from "@zaytra/drizzle-query";
import { createCursorQuery } from "@zaytra/drizzle-query/cursor";

const tasksQuery = createQuery(tasks).defaultOrder("createdAt:desc").maxLimit(100);

const tasksCursor = createCursorQuery(tasksQuery, {
  name: "task",
  tieBreaker: "id",
});

// Forward pagination
const page1 = await tasksCursor.execute(db, {
  limit: 10,
  direction: "forward",
  where: { status: "active" },
});

// Next page
const page2 = await tasksCursor.execute(db, {
  limit: 10,
  direction: "forward",
  cursor: page1.endCursor,
});

// Backward pagination
const prevPage = await tasksCursor.execute(db, {
  limit: 10,
  direction: "backward",
  cursor: page2.startCursor,
});
```

#### Cursor Result

```typescript
type CursorQueryResult<T> = {
  items: T[];
  cursors: string[];
  hasMore: boolean;
  startCursor: string | null;
  endCursor: string | null;
  filtersChanged: boolean;
};
```

## Configuration Options

### Query Builder Config

```typescript
const query = createQuery(users)
  .defaultOrder("createdAt:desc") // Default sort order
  .defaultLimit(20) // Default page size
  .maxLimit(100) // Maximum allowed limit
  .defaultSelect(["id", "name"]) // Default fields to return
  .include(["id"]) // Always include these fields
  .exclude(["password"]); // Never return these fields
```

Mandatory conditions (project, soft delete) are set by the repository via `scope`: it is added to
the user `where` with AND and is not counted towards the `where` limits.

```typescript
query.execute(db, { where: args.where, scope: { projectId: { _eq: projectId } } });
```

### Getting SQL Without Executing

```typescript
const sql = query.getSql({
  where: { status: "active" },
  limit: 10,
});

console.log(sql.toQuery()); // { sql: "SELECT ...", params: [...] }
```

## Types

### Exported Types

```typescript
import type {
  // Query types
  FieldsDef,
  NestedPaths,
  NestedWhereInput,
  OrderPath,
  FilterOperators,
  FilterValue,
  ScalarValue,
  QueryBuilderConfig,
  DrizzleExecutor,
} from "@zaytra/drizzle-query";

import type {
  // Cursor pagination types
  CursorQueryConfig,
  CursorQueryInput,
  CursorQueryResult,
  CursorDirection,
} from "@zaytra/drizzle-query/cursor";

import type {
  // Relay pagination types
  RelayQueryConfig,
  RelayQueryInput,
  RelayQueryResult,
  Connection,
  Edge,
  PageInfo,
} from "@zaytra/drizzle-query/relay";
```

## Join Types

```typescript
// Available join types
field(users.addressId).leftJoin(addressQuery, addresses.id);
field(users.addressId).innerJoin(addressQuery, addresses.id);
field(users.addressId).rightJoin(addressQuery, addresses.id);
field(users.addressId).fullJoin(addressQuery, addresses.id);
```

## View Support

Full support for Drizzle ORM views with the same API as tables.

### Basic View Query

```typescript
import { pgView, sql } from "drizzle-orm/pg-core";

// Define a view
const taskStatsView = pgView("task_stats_view").as((qb) =>
  qb
    .select({
      taskId: sprintItems.taskId,
      totalDone: sql<number>`SUM(${sprintItems.points})`.as("total_done"),
      effort: sql<number>`SUM(${sprintItems.points} * ${sprintItems.estimate})`.as("effort"),
    })
    .from(sprintItems)
    .groupBy(sprintItems.taskId),
);

// Create query from view (auto-discovers all fields)
const statsQuery = createQuery(taskStatsView);

// Execute with filters and sorting
const results = await statsQuery.execute(db, {
  select: ["taskId", "totalDone", "effort"],
  where: { totalDone: { _gte: 100 } },
  order: [{ field: "effort", direction: "desc" }],
});
```

### View with Custom Fields

```typescript
// Define fields explicitly (supports SQL.Aliased fields)
const statsQuery = createQuery(taskStatsView, {
  taskId: field(taskStatsView.taskId),
  totalDone: field(taskStatsView.totalDone), // SQL.Aliased field
  effort: field(taskStatsView.effort), // SQL.Aliased field
});
```

### Table → View JOINs

```typescript
// Join table to view
const tasksWithStats = createQuery(tasks, {
  id: field(tasks.id),
  code: field(tasks.code),
  estimate: field(tasks.estimate),
  // LEFT JOIN to stats view
  stats: field(tasks.id).leftJoin(statsQuery, taskStatsView.taskId),
});

// Use nested paths with view fields
const results = await tasksWithStats.execute(db, {
  select: ["id", "code", "stats.totalDone", "stats.effort"],
  where: {
    stats: { totalDone: { _gte: 50 } },
    estimate: { _lte: 100 },
  },
  order: [{ field: "stats.effort", direction: "desc" }],
});
```

### View → Table JOINs

```typescript
const activeUsersView = pgView("active_users_view").as((qb) =>
  qb
    .select({ id: users.id, email: users.email })
    .from(users)
    .where(sql`${users.isActive} = true`),
);

// Join view to table
const usersWithSprints = createQuery(activeUsersView, {
  id: field(activeUsersView.id),
  email: field(activeUsersView.email),
  sprints: field(activeUsersView.id).leftJoin(sprintsQuery, sprints.userId),
});
```

### View → View JOINs

```typescript
// Join view to another view
const tasksWithSectionStats = createQuery(publishedTasksView, {
  id: field(publishedTasksView.id),
  sectionId: field(publishedTasksView.sectionId),
  sectionStats: field(publishedTasksView.sectionId).leftJoin(
    sectionStatsViewQuery,
    sectionStatsView.sectionId,
  ),
});
```

### Deep Nested JOINs with Views

```typescript
// View → Table → Table chain
const publishedWithTranslations = createQuery(publishedTasksView, {
  id: field(publishedTasksView.id),
  code: field(publishedTasksView.code),
  section: field(publishedTasksView.sectionId).leftJoin(
    sectionsWithTranslationsQuery, // Table with nested translation join
    sections.id,
  ),
});

// Query with deep nested paths
const results = await publishedWithTranslations.execute(db, {
  select: ["id", "code", "section.slug", "section.translation.value"],
  where: {
    section: {
      isVisible: { _eq: true },
      translation: { locale: { _eq: "en" } },
    },
  },
  order: [
    { field: "section.translation.value", direction: "asc" },
    { field: "section.slug", direction: "asc" },
  ],
});
```

### Schema-Qualified Views

```typescript
import { pgSchema } from "drizzle-orm/pg-core";

const analyticsSchema = pgSchema("analytics");

const userActivityView = analyticsSchema.view("user_activity_view").as((qb) =>
  qb
    .select({
      userId: users.id,
      daysSinceCreation: sql<number>`EXTRACT(DAY FROM NOW() - ${users.createdAt})`.as(
        "days_since_creation",
      ),
    })
    .from(users),
);

// Works the same way
const activityQuery = createQuery(userActivityView);
// Generates: FROM "analytics"."user_activity_view" AS "t0_user_activity_view"
```

### Cursor Pagination with Views

Views fully support cursor pagination with nested field sorting:

```typescript
import { createSchema } from "@zaytra/drizzle-query";
import { createRelayBuilder } from "@zaytra/drizzle-query/cursor";

// Define view schema with translation join
const tasksViewSchema = createSchema({
  table: tasksView,
  tableName: "tasks_view",
  fields: {
    id: { column: "id" },
    handle: { column: "handle" },
    estimate: { column: "estimate" },
    estimateRange: { column: "estimate_range" },
    translation: {
      column: "id",
      join: {
        schema: () => translationsSchema,
        column: "entityId",
      },
    },
  },
});

// Create relay builder
const tasksRelay = createRelayBuilder(tasksViewSchema, {
  cursorType: "task",
  tieBreaker: "id",
});

// Paginate with nested field sorting
const page1 = await tasksRelay.query(db, {
  first: 10,
  orderBy: [{ field: "translation.value", direction: "asc" }],
  select: ["id", "handle", "estimateRange", "translation.value"],
});

// Cursor contains nested field values
// { seek: [{ field: "translation.value", value: "Alpha", direction: "asc" }, { field: "id", ... }] }

// Continue pagination
const page2 = await tasksRelay.query(db, {
  first: 10,
  after: page1.pageInfo.endCursor,
  orderBy: [{ field: "translation.value", direction: "asc" }],
  select: ["id", "handle", "translation.value"],
});
```

#### Multi-field Sort with Nested Paths

```typescript
// Sort by multiple fields including nested
const results = await tasksRelay.query(db, {
  first: 20,
  orderBy: [
    { field: "estimate", direction: "asc" },
    { field: "translation.value", direction: "asc" },
  ],
  where: {
    estimateRange: { _eq: "medium" },
    translation: { searchValue: { _containsi: "portal" } },
  },
  select: ["id", "estimate", "estimateRange", "translation.value"],
});

// Cursor structure includes all sort fields + tieBreaker:
// seek: [
//   { field: "estimate", value: 500, direction: "asc" },
//   { field: "translation.value", value: "Smartportal", direction: "asc" },
//   { field: "id", value: "uuid-123", direction: "asc" }
// ]
```

#### Backward Pagination with Views

```typescript
// Get last N items
const lastPage = await tasksRelay.query(db, {
  last: 10,
  orderBy: [{ field: "translation.value", direction: "asc" }],
  select: ["id", "translation.value"],
});

// Go backward from a cursor
const prevPage = await tasksRelay.query(db, {
  last: 10,
  before: lastPage.pageInfo.startCursor,
  orderBy: [{ field: "translation.value", direction: "asc" }],
  select: ["id", "translation.value"],
});
```

### View Features Summary

| Feature                                   | Support |
| ----------------------------------------- | ------- |
| Auto-discover view fields                 | ✅      |
| SQL.Aliased fields (computed columns)     | ✅      |
| WHERE on view fields                      | ✅      |
| ORDER BY on view fields                   | ✅      |
| ORDER BY on nested joined fields          | ✅      |
| Table → View JOINs                        | ✅      |
| View → Table JOINs                        | ✅      |
| View → View JOINs                         | ✅      |
| Deep nested JOINs (3+ levels)             | ✅      |
| All JOIN types (LEFT, INNER, RIGHT, FULL) | ✅      |
| Schema-qualified views                    | ✅      |
| Complex _and/_or conditions               | ✅      |
| Relay cursor pagination                   | ✅      |
| Cursor with nested sort fields            | ✅      |
| Multi-field cursor (lexicographic)        | ✅      |
| Backward pagination (last/before)         | ✅      |

## Requirements

- Node.js >= 18.0.0
- TypeScript >= 5.0 (recommended for best type inference)
- drizzle-orm >= 0.30.0

## License

Apache-2.0

## Runtime subqueries

`subquery()` creates an immutable query descriptor. The SQL is assembled when the outer query runs;
there is no separate loading of values into the application.

```typescript
const tasksQuery = createQuery(tasks);
const membershipQuery = createQuery(collectionItems);

const membership = membershipQuery.subquery({
  correlate: {
    taskId: tasksQuery.ref("id"),
    projectId: tasksQuery.ref("projectId"),
  },
  where: { collectionId: { _in: collectionIds } },
});

const where = {
  projectId: trustedProjectId,
  _notExists: membership,
} satisfies InferExecuteOptions<typeof tasksQuery>["where"];

const rows = await tasksQuery.execute(db, { where });
const total = await tasksQuery.count(db, { where });
```

`_in` and `_notIn` need exactly one column in `select`:

```typescript
const selectedIds = membershipQuery.subquery({
  select: "taskId",
  where: { projectId: trustedProjectId, collectionId: { _in: collectionIds } },
});
tasksQuery.getSql({ where: { id: { _in: selectedIds } } });
```

`select` may go through declared JOINs. Correlations use only local scalar fields of the child and
of the immediate outer query. A JOIN filter and logical operators do not change the outer SELECT
scope. For a self-reference, `ref` resolves to the parent scope. Fluent settings keep the identity
of the declaration.

The inner `where` of a subquery is set only explicitly; the correlation is added with AND. Inner
select, include/exclude, order and limit settings are not applied. Nullable columns keep SQL
semantics: a NULL in the `_notIn` result may exclude rows, so a non-membership check is usually
expressed via `_notExists`.

Nested subqueries, COUNT, Relay and regular cursors are supported. The initial nesting limit is 5;
it is set via `maxSubqueryDepth(n)` and is counted separately from JOINs. The cursor contains the
full SHA-256 of the normalized `where` and additional `filters`. When the filter changes, the old
cursor is ignored and the result contains `filtersChanged`.

`InferRuntimeWhere` and `InferExecuteOptions` include descriptors. `InferWhere` and
`NestedWhereInput` remain serializable types for the public API. GraphQL generators publish only
value lists for IN and do not publish `_exists`/`_notExists`.
