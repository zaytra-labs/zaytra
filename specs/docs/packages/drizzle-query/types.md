---
tags:
  - drizzle-query
  - typescript
  - type-inference
  - graphql
  - codegen
related:
  - drizzle-query/index
  - drizzle-query/query-builder
  - graphql-resolver
---

# Type inference and GraphQL codegen

TypeScript type utilities and GraphQL schema generation.

## Overview

`@zaytra/drizzle-query` provides comprehensive type inference from query builders, enabling:

- Full type safety for queries, filters, and results
- Automatic GraphQL input type generation
- Nested path type inference for joins

## Type Inference Utilities

### InferFields

Extract field names from a query builder:

```typescript
import type { InferFields } from "@zaytra/drizzle-query";

const usersQuery = createQuery(users, {
  id: field(users.id),
  name: field(users.name),
  email: field(users.email),
  address: field(users.addressId).leftJoin(addressQuery, addresses.id),
});

type UserFields = InferFields<typeof usersQuery>;
// "id" | "name" | "email" | "address" | "address.street" | "address.city" | ...
```

### InferWhere

Extract the `where` input type:

```typescript
import type { InferWhere } from "@zaytra/drizzle-query";

type UserWhereInput = InferWhere<typeof usersQuery>;
// {
//   id?: string | { _eq?: string; _neq?: string; _in?: string[]; ... };
//   name?: string | { _eq?: string; _contains?: string; ... };
//   address?: {
//     city?: string | { _eq?: string; ... };
//     ...
//   };
//   _and?: UserWhereInput[];
//   _or?: UserWhereInput[];
//   _not?: UserWhereInput;
// }
```

### InferOrder

Extract the sort input type:

```typescript
import type { InferOrder } from "@zaytra/drizzle-query";

type UserOrderInput = InferOrder<typeof usersQuery>;
// {
//   field: "id" | "name" | "email" | "address.city" | "address.country" | ...;
//   direction: "asc" | "desc";
// }
```

### InferSelect

Extract the selectable fields:

```typescript
import type { InferSelect } from "@zaytra/drizzle-query";

type UserSelect = InferSelect<typeof usersQuery>;
// ("id" | "name" | "email" | "address" | "address.street" | "address.city" | ...)[]
```

### InferResult

Extract the query result type:

```typescript
import type { InferResult } from "@zaytra/drizzle-query";

type UserResult = InferResult<typeof usersQuery>;
// {
//   id: string;
//   name: string;
//   email: string;
//   address: {
//     street: string;
//     city: string;
//     country: string;
//   } | null;
// }
```

### InferRelayInput

Extract the Relay pagination input type:

```typescript
import type { InferRelayInput } from "@zaytra/drizzle-query";

type DocumentsQueryInput = InferRelayInput<typeof documentsSchema>;
// {
//   first?: number;
//   after?: string;
//   last?: number;
//   before?: string;
//   where?: DocumentWhereInput;
//   orderBy?: DocumentOrderInput[];
//   select?: DocumentSelect;
// }
```

## Nested Path Types

### NestedPaths

Generate all possible nested paths:

```typescript
import type { NestedPaths } from "@zaytra/drizzle-query";

type WorklogFields = {
  id: true;
  status: true;
  items: {
    points: true;
    document: {
      code: true;
      duration: true;
    };
  };
};

type Paths = NestedPaths<WorklogFields>;
// "id" | "status" | "items" | "items.points" | "items.document" |
// "items.document.code" | "items.document.duration"
```

### FieldsDef

Define the field structure for type inference:

```typescript
import type { FieldsDef } from "@zaytra/drizzle-query";

// Auto-inferred from createQuery
const query = createQuery(users, {
  id: field(users.id),
  profile: field(users.profileId).leftJoin(profileQuery, profiles.id),
});

// FieldsDef is inferred as:
// {
//   id: true;
//   profile: {
//     bio: true;
//     avatar: true;
//   };
// }
```

## GraphQL Code Generation

### Generate Input Types

```typescript
import {
  generateGraphQLTypes,
  generateWhereInputType,
  generateOrderByInputType,
} from "@zaytra/drizzle-query";

// Generate all types for a query
const types = generateGraphQLTypes(documentsQuery, {
  typeName: "Document",
});

console.log(types);
// input DocumentWhereInput {
//   id: IDFilter
//   title: StringFilter
//   duration: FloatFilter
//   folder: FolderWhereInput
//   _and: [DocumentWhereInput!]
//   _or: [DocumentWhereInput!]
//   _not: DocumentWhereInput
// }
//
// input DocumentOrderByInput {
//   field: DocumentOrderField!
//   direction: OrderDirection!
// }
//
// enum DocumentOrderField {
//   ID
//   TITLE
//   DURATION
//   CREATED_AT
//   FOLDER_NAME
// }
```

### Generate Where Input Only

```typescript
const whereType = generateWhereInputType(documentsQuery, {
  typeName: "DocumentWhereInput",
});

console.log(whereType);
// input DocumentWhereInput {
//   id: IDFilter
//   title: StringFilter
//   duration: FloatFilter
//   ...
// }
```

### Relations in WhereInput

Relation fields are included in `WhereInput` only if a GraphQL type name is set for them in
`relationTypes`. Relations are not included in sorting.

```typescript
generateWhereInputType(documentRelayQuery, "Document", {
  relationTypes: { primaryFolder: "Folder", versions: "DocumentVersion" },
});
// input DocumentWhereInput {
//   ...
//   primaryFolder: FolderWhereInput
//   versions: DocumentVersionsRelationFilter
// }
//
// input DocumentVersionsRelationFilter {
//   _some: VersionWhereInput
//   _every: VersionWhereInput
//   _none: VersionWhereInput
// }
```

`FolderWhereInput` and `VersionWhereInput` are generated separately from the same queries that are
used as relation targets, so that the fields and mappers match.

### Generate OrderBy Input Only

```typescript
const orderType = generateOrderByInputType(documentsQuery, {
  typeName: "DocumentOrderByInput",
  enumName: "DocumentOrderField",
});

console.log(orderType);
// enum DocumentOrderField {
//   ID
//   TITLE
//   DURATION
// }
//
// input DocumentOrderByInput {
//   field: DocumentOrderField!
//   direction: OrderDirection!
// }
```

### Filter Type Mapping

| Drizzle Type                  | GraphQL Filter Type   |
| ----------------------------- | --------------------- |
| `string`                      | `StringFilter`        |
| `number` (int)                | `IntFilter`           |
| `number` (float)              | `FloatFilter`         |
| `boolean`                     | `BooleanFilter`       |
| `timestamptz`                 | `DateTimeFilter`      |
| `date`                        | `CalendarDateFilter`  |
| `timestamp without time zone` | `LocalDateTimeFilter` |
| `uuid`                        | `IDFilter`            |

### Built-in Filter Types

```graphql
input StringFilter {
  _eq: String
  _neq: String
  _in: [String!]
  _notIn: [String!]
  _contains: String
  _containsi: String
  _startsWith: String
  _endsWith: String
  _is: null
  _isNot: null
}

input IntFilter {
  _eq: Int
  _neq: Int
  _gt: Int
  _gte: Int
  _lt: Int
  _lte: Int
  _in: [Int!]
  _notIn: [Int!]
  _between: [Int!]
  _is: null
  _isNot: null
}

enum OrderDirection {
  ASC
  DESC
}
```

## Usage with graphql-resolver

Integration with `@zaytra/graphql-resolver` for GraphQL resolvers:

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";
import type { InferWhere, InferOrder, InferResult } from "@zaytra/drizzle-query";

// Define query
const documentsQuery = createQuery(documents, {
  id: field(documents.id),
  title: field(documents.title),
  duration: field(documents.duration),
  folder: field(documents.folderId).leftJoin(folderQuery, folders.id),
});

// Infer types
type DocumentWhere = InferWhere<typeof documentsQuery>;
type DocumentOrder = InferOrder<typeof documentsQuery>;
type Document = InferResult<typeof documentsQuery>;

// Use in resolver
@Resolver()
class DocumentResolver {
  @Query()
  async documents(
    @Args()
    args: {
      where?: DocumentWhere;
      orderBy?: DocumentOrder[];
      first?: number;
      after?: string;
    },
  ): Promise<DocumentConnection> {
    const result = await documentsPagination.query(db, {
      first: args.first,
      after: args.after,
      where: args.where,
      orderBy: args.orderBy,
    });

    return {
      edges: result.edges,
      pageInfo: result.pageInfo,
    };
  }
}
```

## Error Types

```typescript
import {
  MaxLimitExceededError,
  InvalidCursorError,
  InvalidFieldError,
  InvalidFilterError,
} from "@zaytra/drizzle-query";

// MaxLimitExceededError
interface MaxLimitExceededError extends Error {
  requested: number;
  maxLimit: number;
}

// InvalidCursorError
interface InvalidCursorError extends Error {
  cursor: string;
  expectedType: string;
}

// InvalidFieldError
interface InvalidFieldError extends Error {
  field: string;
  availableFields: string[];
}

// InvalidFilterError
interface InvalidFilterError extends Error {
  field: string;
  operator: string;
  value: unknown;
}
```

## Full Type Example

```typescript
import { createQuery, field } from "@zaytra/drizzle-query";
import type {
  InferFields,
  InferWhere,
  InferOrder,
  InferSelect,
  InferResult,
  InferRelayInput,
} from "@zaytra/drizzle-query";

// Define the query builder
const worklogsQuery = createQuery(worklogs, {
  id: field(worklogs.id),
  status: field(worklogs.status),
  total: field(worklogs.total),
  createdAt: field(worklogs.createdAt),
  contact: field(worklogs.contactId).leftJoin(contactQuery, contacts.id),
  items: field(worklogs.id).leftJoin(worklogLinesQuery, worklogLines.worklogId),
});

// Infer all types
type WorklogFields = InferFields<typeof worklogsQuery>;
// "id" | "status" | "total" | "createdAt" | "contact" | "contact.name" | ...

type WorklogWhere = InferWhere<typeof worklogsQuery>;
// { id?: ...; status?: ...; contact?: { name?: ...; }; ... }

type WorklogOrder = InferOrder<typeof worklogsQuery>;
// { field: WorklogFields; direction: "asc" | "desc"; }

type WorklogSelect = InferSelect<typeof worklogsQuery>;
// WorklogFields[]

type WorklogResult = InferResult<typeof worklogsQuery>;
// { id: string; status: string; contact: { name: string; } | null; ... }

// Use types in functions
async function getWorklogs(
  where: WorklogWhere,
  orderBy: WorklogOrder[],
  select: WorklogSelect,
): Promise<WorklogResult[]> {
  return worklogsQuery.execute(db, { where, order: orderBy, select });
}
```

## Related documentation

- [[specs/docs/packages/drizzle-query/index]] — Package overview
- [[specs/docs/packages/drizzle-query/query-builder]] — Query builder configuration
- [[specs/docs/packages/graphql-resolver/index]] — GraphQL resolver framework and Drizzle
  integration
