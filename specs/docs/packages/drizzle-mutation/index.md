---
tags:
  - package
  - drizzle
  - mutation
  - diff
  - repository
related:
  - drizzle-query/index
  - specs/docs/patterns/no-cas
  - specs/docs/patterns/repository
  - specs/docs/patterns/script
  - service-runtime/transaction-manager
---

# @zaytra/drizzle-mutation

Architectural plan for a type-safe mutation planner for Drizzle ORM.

## Goal

`@zaytra/drizzle-mutation` should generate deterministic database mutation plans based on typed
input and the current state in the database. The package complements `@zaytra/drizzle-query`: query
builders read graph-shaped data, and mutation builders sync graph-shaped aggregate input back to
PostgreSQL.

The package must not replace scripts, repositories, validation, authorization or business workflows.
It is a low-level repository helper for repetitive insert, update, delete and nested-collection sync
logic.

## Problem

Complex update mutations often require the same sequence of steps:

1. Load the current aggregate from the database.
2. Compare it with the user input.
3. Update the changed scalar fields.
4. Insert nested records that are present in the input but missing in the database.
5. Update nested records that exist both in the input and in the database.
6. Delete, soft-delete, detach or ignore nested records that are missing from the input.
7. Run all operations in a single transaction.

Writing this logic by hand in every repository leads to duplication and inconsistent behavior around
tenancy filters, timestamps, nested deletes and idempotent updates.

## Non-goals

- Do not expose raw JSON Patch as the main public API.
- Do not encode business rules inside the mutation builder.
- Do not perform authorization checks.
- Do not replace the Script Pattern for GraphQL mutations.
- Do not bypass repository transaction-aware connections.
- Do not infer destructive deletes implicitly without explicit configuration.
- Do not generate Drizzle migrations.

## Layers

```text
GraphQL resolver
  -> Script
     - validation
     - authorization
     - business invariants
     - workflow orchestration
    -> Repository
       - tenant context
       - aggregate-specific persistence methods
      -> drizzle-mutation
         - load current state
         - normalize input/state
         - build mutation plan
         - execute Drizzle operations
        -> Drizzle ORM
```

Repositories remain the integration point. They pass `this.connection` to the mutation builder, so
transaction propagation still goes through `TransactionManager`.

## Core idea

The central abstraction is the aggregate mutation config:

```typescript
import { createMutation, field, relation } from "@zaytra/drizzle-mutation";

export const documentMutation = createMutation(documents, {
  name: "document",
  key: documents.id,

  scope: ({ ctx }) => eq(documents.projectId, ctx.project.id),

  fields: {
    title: field(documents.title),
    status: field(documents.status),
    description: field(documents.description),
  },

  relations: {
    versions: relation(documentVersions, {
      kind: "many",
      key: documentVersions.id,
      parentKey: documents.id,
      childForeignKey: documentVersions.documentId,

      fields: {
        code: field(documentVersions.code),
        amount: field(documentVersions.amount),
      },

      missing: "delete",
    }),
  },

  timestamps: {
    createdAt: documents.createdAt,
    updatedAt: documents.updatedAt,
  },
});
```

Example usage in a repository:

```typescript
async syncDocument(input: DocumentSyncInput): Promise<DocumentMutationResult> {
  return documentMutation.apply(this.connection, {
    id: input.id,
    input,
    ctx: this.ctx,
  });
}
```

## Public API

### createMutation()

Creates an immutable mutation builder for a single aggregate root.

```typescript
const mutation = createMutation(table, config).defaultMissing("ignore").returning(["id"]);
```

Configuration methods should return a new builder, like the immutable builder style of
`drizzle-query`.

### diff()

Builds a mutation plan without executing it.

```typescript
const plan = await documentMutation.diff(db, {
  id: documentId,
  input,
  ctx,
});
```

Use cases:

- audit preview;
- debugging generated operations;
- dry-run validation;
- snapshot testing;
- building an event payload.

### apply()

Builds and executes a mutation plan.

```typescript
const result = await documentMutation.apply(db, {
  id: documentId,
  input,
  ctx,
});
```

`apply()` must run through the connection passed by the repository. It must not create a new
database connection or a new transaction manager.

### plan()

Builds a plan from an already loaded current state.

```typescript
const current = await repository.document.findAggregate(input.id);
const plan = documentMutation.plan({
  current,
  input,
  ctx,
});
```

This avoids a second read if the script or repository has already loaded the aggregate for business
validation.

## Operation model

The internal planner generates normalized operations:

```typescript
type MutationOperation =
  InsertOperation | UpdateOperation | DeleteOperation | SoftDeleteOperation | DetachOperation;

interface InsertOperation {
  readonly type: "insert";
  readonly path: string;
  readonly table: unknown;
  readonly values: Record<string, unknown>;
  readonly returning?: Record<string, unknown>;
}

interface UpdateOperation {
  readonly type: "update";
  readonly path: string;
  readonly table: unknown;
  readonly where: unknown;
  readonly set: Record<string, unknown>;
}

interface DeleteOperation {
  readonly type: "delete";
  readonly path: string;
  readonly table: unknown;
  readonly where: unknown;
}

interface SoftDeleteOperation {
  readonly type: "softDelete";
  readonly path: string;
  readonly table: unknown;
  readonly where: unknown;
  readonly set: Record<string, unknown>;
}

interface DetachOperation {
  readonly type: "detach";
  readonly path: string;
  readonly table: unknown;
  readonly where: unknown;
  readonly set: Record<string, unknown>;
}
```

The execution layer converts these operations into Drizzle insert, update and delete calls.

## Internal architecture

```text
createMutation()
  -> Config Compiler
     - validates relation config
     - resolves keys and field mappings
     - prepares type metadata
  -> Snapshot Loader
     - selects current aggregate state
     - applies tenant scope
     - applies soft-delete filters
  -> Normalizer
     - converts input into comparable nodes
     - converts database rows into comparable nodes
     - applies defaults and generated IDs
  -> Diff Engine
     - compares scalar fields
     - matches collection items by configured identity
     - emits logical changes
  -> Plan Builder
     - converts changes into operations
     - orders operations by dependency
     - adds scope and timestamps
  -> Executor
     - executes operations through Drizzle
     - collects returning data
     - verifies affected-row cardinality
```

## Diff semantics

### Object Fields

For scalar fields:

- `undefined` means "not provided" and must not update the column.
- `null` means "set the database column to null" if the field is nullable.
- equal values produce no operations.
- changed values produce a single update operation for the owning row.

### Collections

Collection items must have an identity strategy:

```typescript
identity: "id";
```

or:

```typescript
identity: (item) => item.code;
```

Matching rules:

| Input item | Database item | Result                    |
| ---------- | ------------- | ------------------------- |
| present    | present       | diff and update           |
| present    | missing       | insert                    |
| missing    | present       | configured missing policy |
| missing    | missing       | no-op                     |

The builder must reject a collection sync if it cannot determine a stable identity.

### Missing Policy

Relations must explicitly define what to do with database rows that are missing from the input:

| Policy       | Behavior                                          |
| ------------ | ------------------------------------------------- |
| `ignore`     | leave database rows unchanged                     |
| `delete`     | physically delete missing rows                    |
| `softDelete` | set the configured delete marker                  |
| `detach`     | set the foreign key to null                       |
| `forbid`     | fail at planning if the input omits existing rows |

The default policy should be `ignore`.

## Tenancy and scope

Every root and relation config must support a `scope` callback:

```typescript
scope: ({ ctx }) => eq(documents.projectId, ctx.project.id);
```

Scope must be applied to:

- root snapshot loads;
- relation snapshot loads;
- update where clauses;
- delete where clauses;

The package should prefer explicit scope configuration over implicit conventions based on column
names.

## No CAS and no optimistic locking

The package does not support CAS or optimistic locking, neither as an option nor as an internal
implementation detail. Config and input cannot accept an expected version/revision/timestamp/hash.
The executor does not add such values to `WHERE`, does not perform read-compare-write and does not
return stale-object conflicts. This ban applies to the database schema, generated plans,
repositories, scripts, workflows and public APIs according to
[[specs/docs/patterns/admin-aggregate-mutations]].

The affected-row count is checked only as a guarantee of identity, tenant scope and the expected
cardinality of the operation. A mismatch is returned as a missing/scope/integrity error and is not a
CAS conflict.

## Timestamps and generated values

The builder should support generated values but not own domain-specific ID rules:

```typescript
defaults: {
  id: () => uuidv7(),
  projectId: ({ ctx }) => ctx.project.id,
}
```

Timestamp helpers:

```typescript
timestamps: {
  createdAt: documents.createdAt,
  updatedAt: documents.updatedAt,
  now: () => new Date().toISOString(),
}
```

Rules:

- insert sets both `createdAt` and `updatedAt`;
- update sets only `updatedAt`, when at least one persisted field has changed;
- no-op plans must not change timestamps.

## Hooks

Hooks must be limited to persistence concerns, not business logic:

```typescript
hooks: {
  beforePlan(context) {},
  beforeOperation(operation, context) {},
  afterOperation(operation, result, context) {},
}
```

Allowed use cases for hooks:

- audit metadata;
- normalized value transforms;
- operation logging;
- injecting generated persistence fields.

Forbidden use cases for hooks:

- permission checks;
- external API calls;
- charge capture;
- workflow orchestration;
- domain transitions that must live in scripts.

## Error Model

The package should throw or return structured technical errors:

| Error                        | Meaning                                                              |
| ---------------------------- | -------------------------------------------------------------------- |
| `InvalidMutationConfigError` | the config cannot be compiled                                        |
| `MissingIdentityError`       | a collection item cannot be matched                                  |
| `MutationCardinalityError`   | affected-row count violates the identity/scope/cardinality invariant |
| `MutationExecutionError`     | a Drizzle operation failed                                           |
| `UnsafeDeleteError`          | a destructive operation has no explicit policy or scope              |

Repository methods may let these errors propagate up to scripts. Scripts translate them into
service-specific `userErrors`.

## Type Inference

The package should infer:

- the input type from the configured fields and relations;
- plan operation paths;
- result entity keys;
- missing-policy-specific input requirements;
- nullable versus optional field behavior.

Example:

```typescript
export type DocumentMutationInput = InferMutationInput<typeof documentMutation>;
export type DocumentMutationPlan = InferMutationPlan<typeof documentMutation>;
export type DocumentMutationResult = InferMutationResult<typeof documentMutation>;
```

## Execution order

The plan builder must order operations by dependencies:

1. Root insert.
2. Parent updates required for child inserts.
3. Child inserts.
4. Child updates.
5. Child detach or soft-delete.
6. Child physical delete.
7. Root update.
8. Root delete.

Physical deletes should usually run from the deepest child up to the root. Inserts should run from
the root down to the child, so that foreign keys are already available.

## Idempotency

The builder should aim for deterministic plans:

- stable operation ordering;
- stable generated IDs, if the caller passes them;
- no update operations for unchanged values;
- no timestamp changes for no-op plans.

Durable idempotency and workflow retry behavior should remain in DBOS scripts/workflows. The
mutation builder may expose plan hashes for idempotency keys, but must not own workflow execution.

## Audit and events

`diff()` should provide enough metadata to build audit/events:

```typescript
interface MutationChange {
  readonly path: string;
  readonly field?: string;
  readonly before: unknown;
  readonly after: unknown;
  readonly operation: "insert" | "update" | "delete" | "softDelete" | "detach";
}
```

Scripts decide which changes become domain events.

## Package structure

```text
packages/drizzle-mutation/
  package.json
  tsconfig.json
  src/
    index.ts
    create-mutation.ts
    config/
      compiler.ts
      errors.ts
      types.ts
    diff/
      compare.ts
      collections.ts
      normalizer.ts
      types.ts
    plan/
      builder.ts
      ordering.ts
      operations.ts
      types.ts
    execute/
      executor.ts
      drizzle-executor.ts
      result.ts
    infer/
      input.ts
      result.ts
      plan.ts
    helpers/
      field.ts
      relation.ts
      timestamps.ts
    __tests__/
      scalar-update.test.ts
      collection-sync.test.ts
      missing-policy.test.ts
      affected-row-cardinality.test.ts
      tenant-scope.test.ts
```

## MVP Scope

The first version should be intentionally narrow:

- a single aggregate root table;
- scalar insert and update;
- one-level `hasMany` relation;
- missing policies `ignore`, `delete` and `forbid`;
- tenant `scope` applied to all writes;
- helper support for `createdAt` and `updatedAt`;
- `diff()`, `plan()` and `apply()`;
- no GraphQL codegen;
- no DBOS integration;
- no many-to-many sync.

## Next phases

### Phase 1: Core Planner

- config compiler;
- scalar field diff;
- insert/update/delete operation model;
- deterministic operation ordering;
- dry-run plan output.

### Phase 2: Repository Integration

- Drizzle executor;
- use of the transaction-aware connection;
- tenant scope enforcement;
- helpers for timestamp and default values;
- affected-row cardinality verification.

### Phase 3: Nested Aggregates

- one-level `hasMany`;
- nested `hasOne`;
- missing policies;
- relation-level scopes;
- child ordering.

### Phase 4: Safety

- unsafe delete detection;
- no-op detection;
- plan hash generation.

### Phase 5: Developer Experience

- type inference helpers;
- clearer error messages;
- plan pretty-printer;
- cookbook examples for documents, versions, media and options.

### Phase 6: Advanced Sync

- many-to-many join table sync;
- soft-delete restoration;
- partial relation patching;
- bulk apply;
- audit change emitters.

## Example: Document Aggregate Sync

Input:

```typescript
{
  id: "document-1",
  title: "T-Shirt",
  versions: [
    { id: "version-1", code: "TS-RED-S", amount: "100.00" },
    { code: "TS-BLUE-M", amount: "120.00" }
  ]
}
```

Current state:

```typescript
{
  id: "document-1",
  title: "Old T-Shirt",
  versions: [
    { id: "version-1", code: "TS-RED-S", amount: "90.00" },
    { id: "version-2", code: "TS-GREEN-L", amount: "110.00" }
  ]
}
```

Generated logical changes:

```text
update document.title: "Old T-Shirt" -> "T-Shirt"
update versions[version-1].amount: "90.00" -> "100.00"
insert versions[new].code: "TS-BLUE-M"
delete versions[version-2]
```

Generated operations:

```text
update documents set title, updated_at where project_id and id
update document_versions set amount, updated_at where project_id and id
insert document_versions values (...)
delete document_versions where project_id and id
```

## Open questions

- Should the builder create generated IDs, or should repositories always pass them themselves?
- Should `apply()` return only the affected IDs or re-read the aggregate after execution?
- Should relation input mean full sync or partial patch semantics by default?
- Should soft-deleted rows be included in snapshot loading for restore support?
- Should this package reuse field metadata from `@zaytra/drizzle-query` or keep independent helpers?

## Recommended defaults

| Concern                  | Default                              |
| ------------------------ | ------------------------------------ |
| Missing collection rows  | `ignore`                             |
| Destructive delete       | requires an explicit relation policy |
| Field omitted from input | no update                            |
| Field set to `null`      | set nullable column to null          |
| Empty `set` object       | no operation                         |
| Timestamp on no-op       | unchanged                            |
| Scope                    | required for tenant-owned aggregates |
| Execution                | repository-provided connection only  |
| Builder style            | immutable fluent API                 |

## See also

- [[specs/docs/packages/drizzle-query/index]] - query builder package
- [[specs/docs/patterns/repository]] - repository pattern with transaction-aware connections
- [[specs/docs/patterns/script]] - mutation business logic pattern
- [[specs/docs/packages/service-runtime/transaction-manager]] - transaction propagation
