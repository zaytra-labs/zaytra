---
tags:
  - drizzle-query
  - filters
  - operators
  - where
  - graphql
related:
  - drizzle-query/index
  - drizzle-query/query-builder
---

# Filter operators

GraphQL-style filter operators for building `where` conditions.

## Overview

All operators use an underscore prefix (`_eq`, `_gt`, etc.) following GraphQL conventions. This
makes them easy to tell apart from field names and makes it possible to build a type-safe filter.

## Comparison operators

### Equality

| Operator | Description | SQL equivalent |
| -------- | ----------- | -------------- |
| `_eq`    | Equal       | `= value`      |
| `_neq`   | Not equal   | `!= value`     |

```typescript
// Exact match
{
  status: {
    _eq: "active";
  }
}
// SQL: status = 'active'

// Shorthand (implicit _eq)
{
  status: "active";
}
// SQL: status = 'active'

// Not equal
{
  status: {
    _neq: "deleted";
  }
}
// SQL: status != 'deleted'
```

### Numeric comparison

| Operator | Description              | SQL equivalent |
| -------- | ------------------------ | -------------- |
| `_gt`    | Greater than             | `> value`      |
| `_gte`   | Greater than or equal to | `>= value`     |
| `_lt`    | Less than                | `< value`      |
| `_lte`   | Less than or equal to    | `<= value`     |

```typescript
// Greater than
{ duration: { _gt: 100 } }
// SQL: duration > 100

// Greater than or equal
{ age: { _gte: 18 } }
// SQL: age >= 18

// Less than
{ quota: { _lt: 10 } }
// SQL: quota < 10

// Less than or equal
{ priority: { _lte: 5 } }
// SQL: priority <= 5

// Range (combined)
{ duration: { _gte: 10, _lte: 100 } }
// SQL: duration >= 10 AND duration <= 100
```

### Range

| Operator   | Description        | SQL equivalent    |
| ---------- | ------------------ | ----------------- |
| `_between` | Between two values | `BETWEEN a AND b` |

```typescript
// Between (inclusive)
{
  duration: {
    _between: [10, 50];
  }
}
// SQL: duration BETWEEN 10 AND 50

// Date range
{
  createdAt: {
    _between: ["2024-01-01T00:00:00.000000Z", "2024-12-31T23:59:59.999999Z"];
  }
}
// SQL: created_at BETWEEN '2024-01-01T00:00:00.000000Z' AND '2024-12-31T23:59:59.999999Z'
```

### Array membership

| Operator | Description  | SQL equivalent    |
| -------- | ------------ | ----------------- |
| `_in`    | In array     | `IN (values)`     |
| `_notIn` | Not in array | `NOT IN (values)` |

```typescript
// In array
{
  status: {
    _in: ["active", "pending"];
  }
}
// SQL: status IN ('active', 'pending')

// Not in array
{
  role: {
    _notIn: ["banned", "suspended"];
  }
}
// SQL: role NOT IN ('banned', 'suspended')

// With IDs
{
  folderId: {
    _in: ["sec_1", "sec_2", "sec_3"];
  }
}
// SQL: folder_id IN ('sec_1', 'sec_2', 'sec_3')
```

### Null check

| Operator | Description | SQL equivalent |
| -------- | ----------- | -------------- |
| `_is`    | Is null     | `IS NULL`      |
| `_isNot` | Is not null | `IS NOT NULL`  |

```typescript
// Is null
{ deletedAt: { _is: null } }
// SQL: deleted_at IS NULL

// Is not null
{ email: { _isNot: null } }
// SQL: email IS NOT NULL

// Soft-delete filter pattern
{ deletedAt: { _is: null }, status: "active" }
// SQL: deleted_at IS NULL AND status = 'active'
```

## String operators

| Operator      | Description                 | SQL equivalent    |
| ------------- | --------------------------- | ----------------- |
| `_contains`   | Contains (case-sensitive)   | `LIKE '%value%'`  |
| `_containsi`  | Contains (case-insensitive) | `ILIKE '%value%'` |
| `_startsWith` | Starts with                 | `LIKE 'value%'`   |
| `_endsWith`   | Ends with                   | `LIKE '%value'`   |

```typescript
// Contains (case-sensitive)
{ name: { _contains: "John" } }
// SQL: name LIKE '%John%'

// Contains (case-insensitive)
{ name: { _containsi: "john" } }
// SQL: name ILIKE '%john%'

// Starts with
{ email: { _startsWith: "admin" } }
// SQL: email LIKE 'admin%'

// Ends with
{ email: { _endsWith: ".com" } }
// SQL: email LIKE '%.com'

// Combined string filters
{
  email: {
    _startsWith: "user",
    _endsWith: "@example.com",
  }
}
// SQL: email LIKE 'user%' AND email LIKE '%@example.com'
```

## Logical operators

### Implicit AND

All conditions at the same level are combined with AND:

```typescript
// All conditions must match
{
  status: "active",
  role: "admin",
  verified: true,
}
// SQL: status = 'active' AND role = 'admin' AND verified = true
```

### Explicit _and

```typescript
{
  _and: [{ status: "active" }, { role: "admin" }, { createdAt: { _gte: "2024-01-01" } }];
}
// SQL: (status = 'active') AND (role = 'admin') AND (created_at >= '2024-01-01')
```

### _or

```typescript
// Either condition matches
{
  _or: [{ role: "admin" }, { role: "moderator" }];
}
// SQL: (role = 'admin') OR (role = 'moderator')

// Multiple OR conditions
{
  _or: [{ status: "active" }, { status: "pending" }, { priority: { _gte: 10 } }];
}
// SQL: (status = 'active') OR (status = 'pending') OR (priority >= 10)
```

### _not

```typescript
// Negate condition
{
  _not: {
    status: "deleted";
  }
}
// SQL: (status = 'deleted') IS NOT TRUE

// Negate complex condition
{
  _not: {
    _or: [{ status: "banned" }, { status: "suspended" }];
  }
}
// SQL: ((status = 'banned') OR (status = 'suspended')) IS NOT TRUE
```

`_not` compiles to `(…) IS NOT TRUE`: a row passes if the condition is false or `NULL` (a `NULL`
value in the field, a missing single relation). Therefore `_not: { title: { _containsi: "x" } }`
includes rows with `title IS NULL`, while `title: { _notContainsi: "x" }` keeps SQL semantics and
does not include such rows. The same applies to `_neq` and `_notIn`.

## Limits

The user's `where` is validated before the SQL is built. Exceeding a limit is rejected with a
`WhereLimitExceededError` (code `WHERE_LIMIT_EXCEEDED`, fields `limit`, `max`, `actual`, `path`).

| Limit                                           | Constant               | Value |
| ----------------------------------------------- | ---------------------- | ----- |
| Number of field conditions                      | `MAX_WHERE_CONDITIONS` | 100   |
| Number of values in a single `_in` / `_notIn`   | `MAX_IN_VALUES`        | 100   |
| Number of logical nodes `_and` / `_or` / `_not` | `MAX_LOGICAL_NODES`    | 50    |
| Nesting depth of `_and` / `_or` / `_not`        | `MAX_LOGICAL_DEPTH`    | 6     |
| Subquery depth (`maxSubqueryDepth`)             | `MAX_SUBQUERY_DEPTH`   | 5     |

- Every field operator and every `field: value` shorthand counts as a condition; `null` operands are
  not counted, except for `_is` / `_isNot`.
- The `_some` / `_every` / `_none` quantifiers and nested relations are not logical nodes, but the
  conditions and depth inside them are counted.
- Trusted service conditions (the `where` of a `hasMany` relation, a single relation scope, cursor
  conditions, `scope` and nodes marked with `trusted()`) are not counted.

### Trusted conditions

Limits apply only to the user's `where`. The repository's mandatory conditions must not consume its
budget and must not make the server-side check differ from the check in Admin:

- `scope` is a trusted condition in the input of `execute`, `count`, `getSql`, Relay and cursor
  queries. It is combined with `where` via AND after the limit check and is part of the cursor hash.
- `trusted(where)` marks a condition object built by the service, for example `_in` over computed
  identifiers. The limit traversal skips the marked node entirely. The mark is bound to the object:
  a copy counts as user input again. A logical wrapper around the user's `where` is still counted,
  so mandatory conditions are passed via `scope`.
- `assertWhereLimits(where)` validates user input at the service boundary and throws
  `WhereLimitExceededError`. The query builder performs the same check automatically.

```typescript
import { trusted } from "@zaytra/drizzle-query";

// Mandatory repository conditions.
await query.execute(db, { where: args.where, scope: { projectId: { _eq: projectId } } });

// A condition computed by the service and passed where only where is accepted.
const folderScope = trusted({ id: { _in: folderIds } });
```

The constants and validation functions are exported from `@zaytra/drizzle-query/limits`. The module
does not depend on Drizzle, so Admin validates the built `where` with the same values:

```typescript
import { checkWhereLimits, formatWhereLimitViolation } from "@zaytra/drizzle-query/limits";

const violation = checkWhereLimits(where);
if (violation) throw new Error(formatWhereLimitViolation(violation));
```

## Combining Operators

### AND with OR

```typescript
{
  status: "active",
  _or: [
    { role: "admin" },
    { permissions: { _contains: "write" } },
  ]
}
// SQL: status = 'active' AND ((role = 'admin') OR (permissions LIKE '%write%'))
```

### Nested Conditions

```typescript
{
  _and: [
    {
      _or: [{ type: "large" }, { credits: { _gte: 100 } }],
    },
    {
      _or: [{ region: "US" }, { region: "EU" }],
    },
  ];
}
// SQL: ((type = 'large') OR (credits >= 100)) AND ((region = 'US') OR (region = 'EU'))
```

### Complex Real-World Example

```typescript
{
  // Active, non-deleted documents
  status: "active",
  deletedAt: { _is: null },

  // In specific duration range
  duration: { _gte: 10, _lte: 1000 },

  // Either featured OR high-rated
  _or: [
    { featured: true },
    { rating: { _gte: 4.5 } },
  ],

  // Not in excluded folders
  folderId: { _notIn: ["sec_excluded_1", "sec_excluded_2"] },

  // Has quota
  quota: { _gt: 0 },
}
```

## Filtering nested fields

When using joins, filter by nested paths:

```typescript
const query = createQuery(worklogs, {
  id: field(worklogs.id),
  contact: field(worklogs.contactId).leftJoin(contactQuery, contacts.id),
});

// Filter by nested field
await query.execute(db, {
  where: {
    contact: {
      country: "US",
      verified: true,
    },
  },
});
// SQL: ... JOIN contacts ON ... WHERE contacts.country = 'US' AND contacts.verified = true

// Combined with top-level filters
await query.execute(db, {
  where: {
    status: "completed",
    contact: { country: { _in: ["US", "CA"] } },
  },
});
```

## Type safety

Filters are fully type-safe:

```typescript
const query = createQuery(documents, {
  id: field(documents.id),
  duration: field(documents.duration), // number
  status: field(documents.status), // string
  active: field(documents.active), // boolean
});

// Type error: duration expects number
{
  duration: {
    _eq: "not a number";
  }
} // Error!

// Type error: unknown field
{
  unknownField: {
    _eq: "value";
  }
} // Error!

// Type error: invalid operator for boolean
{
  active: {
    _contains: "text";
  }
} // Error!
```

## Related documentation

- [[specs/docs/packages/drizzle-query/index]] — Package overview
- [[specs/docs/packages/drizzle-query/query-builder]] — Query builder API
- [[specs/docs/packages/drizzle-query/joins]] — Filtering on joined tables
