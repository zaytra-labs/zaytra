---
tags:
  - service-runtime
  - transaction
  - drizzle
  - async-local-storage
  - database
related:
  - service-runtime/index
  - service-runtime/kernel
  - drizzle-query
---

# TransactionManager

Drizzle ORM transaction management based on AsyncLocalStorage.

## Overview

`TransactionManager` provides transparent transaction propagation across async call stacks using
Node.js `AsyncLocalStorage`. This enables:

1. **Automatic Transaction Wrapping** — Via `@Transactional` decorator or `Kernel.executeScript()`
2. **Transaction Propagation** — Nested calls reuse the same transaction
3. **Connection Abstraction** — `getConnection()` returns tx or db automatically
4. **Manual Control** — `run()` method for explicit transaction boundaries

## Architecture

```
┌─────────────────────────────────────────────────────────────┐
│                    AsyncLocalStorage                         │
│                                                              │
│   ┌─────────────┐   ┌─────────────┐   ┌─────────────┐       │
│   │  Request 1  │   │  Request 2  │   │  Request 3  │       │
│   │  tx: TX_A   │   │  tx: TX_B   │   │  tx: null   │       │
│   └─────────────┘   └─────────────┘   └─────────────┘       │
│                                                              │
└─────────────────────────────────────────────────────────────┘
                            │
                            ▼
┌─────────────────────────────────────────────────────────────┐
│                   TransactionManager                         │
│                                                              │
│   getConnection() → returns TX_A, TX_B, or db               │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

## Basic Usage

### Creating TransactionManager

```typescript
import { TransactionManager } from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool } from "pg";

const client = new Pool({ connectionString });
const db = drizzle({ client, schema });
const txManager = new TransactionManager(db);
```

### In Repository Pattern

```typescript
import { Injectable } from "@nestjs/common";
import {
  TransactionManager,
  Transactional,
  ReadOnly,
  InjectDatabaseClient,
  DatabaseClient,
} from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";

@Injectable()
class DocumentRepository {
  readonly txManager: TransactionManager<DrizzleDatabase>;

  constructor(@InjectDatabaseClient() client: DatabaseClient) {
    const db = drizzle({ client, schema });
    this.txManager = new TransactionManager(db);
  }

  // Always use getConnection() for queries
  protected get connection() {
    return this.txManager.getConnection();
  }

  @Transactional()
  async create(data: NewDocument): Promise<Document> {
    const [document] = await this.connection.insert(documents).values(data).returning();
    return document;
  }

  @ReadOnly()
  async findById(id: string): Promise<Document | null> {
    const result = await this.connection.select().from(documents).where(eq(documents.id, id));
    return result[0] ?? null;
  }
}
```

## API Reference

### getConnection()

Returns the current transaction or the database connection:

```typescript
txManager.getConnection(): DrizzleDatabase | DrizzleTransaction

// Usage
const conn = this.txManager.getConnection();
await conn.select().from(documents);
```

**Behavior:**

- If inside transaction context → returns transaction
- If outside transaction context → returns database connection

### run()

Executes a function inside a transaction:

```typescript
txManager.run<T>(fn: () => Promise<T>): Promise<T>

// Example
const result = await txManager.run(async () => {
  await this.create(document1);
  await this.create(document2);
  return "success";
});
// Both creates succeed or both fail
```

**Transaction behavior:**

- Starts new transaction if not in one
- Reuses existing transaction if already in one (nesting)
- Commits on success
- Rolls back on error

### runWithExistingTransaction()

Injects a transaction whose lifecycle is managed by another component, e.g. a DBOS datasource:

```typescript
txManager.runWithExistingTransaction(tx, async () => {
  await repository.write(input);
});
```

The method never calls `transaction()` on the root database. Nested `run()` or `@Transactional()`
calls reuse the exact injected transaction. Attempting to replace an active transaction with a
different object throws a configuration error. Each `TransactionManager` retains its own isolated
`AsyncLocalStorage`; therefore all repositories of one aggregate graph must use the manager instance
of the aggregate repository.

### runReadOnly()

Execute a function over a read-only connection:

```typescript
txManager.runReadOnly<T>(fn: () => Promise<T>): Promise<T>

// Example
const documents = await txManager.runReadOnly(async () => {
  return this.connection.select().from(documents).limit(10);
});
```

### Static Methods

```typescript
// Check if currently in transaction
TransactionManager.isInTransaction(): boolean

// Get current nesting depth
TransactionManager.getDepth(): number

// Get current transaction (or null)
TransactionManager.getCurrent<Tx>(): Tx | null
```

## Decorators

### @Transactional()

Wraps a method in a transaction:

```typescript
import { Transactional } from "@zaytra/service-runtime";

class DocumentRepository {
  @Transactional()
  async create(data: NewDocument): Promise<Document> {
    // Automatically wrapped in transaction
    return this.connection.insert(documents).values(data).returning();
  }

  @Transactional()
  async createMany(items: NewDocument[]): Promise<Document[]> {
    // All inserts in same transaction
    const results: Document[] = [];
    for (const item of items) {
      const [document] = await this.connection.insert(documents).values(item).returning();
      results.push(document);
    }
    return results;
  }
}
```

### @ReadOnly()

Documents read intent, using the existing transaction if there is one:

```typescript
import { ReadOnly } from "@zaytra/service-runtime";

class DocumentRepository {
  @ReadOnly()
  async findById(id: string): Promise<Document | null> {
    const result = await this.connection.select().from(documents).where(eq(documents.id, id));
    return result[0] ?? null;
  }

  @ReadOnly()
  async findAll(limit: number): Promise<Document[]> {
    return this.connection.select().from(documents).limit(limit);
  }
}
```

**Note:** `@ReadOnly()` doesn't prevent writes—it's a documentation hint and ensures the method uses
the current connection context.

## Transaction Propagation

### Nested Transactions

Nested `@Transactional` calls use the same transaction:

```typescript
class InvoiceService {
  @Transactional()
  async createInvoice(input: InvoiceInput): Promise<Invoice> {
    // Transaction starts here
    const invoice = await this.invoiceRepo.create(input);

    // This runs in the SAME transaction
    await this.lineItemRepo.createMany(input.items);

    // And this too
    await this.quotaRepo.decrementQuota(input.items);

    return invoice;
    // Transaction commits here (if all succeeded)
  }
}

class LineItemRepository {
  @Transactional()
  async createMany(items: LineItemInput[]): Promise<LineItem[]> {
    // Reuses parent transaction (no new BEGIN)
    const results: LineItem[] = [];
    for (const item of items) {
      results.push(await this.create(item));
    }
    return results;
  }
}
```

### Cross-Repository Transactions

```typescript
class SubmissionService {
  constructor(
    private draftRepo: DraftRepository,
    private invoiceRepo: InvoiceRepository,
    private quotaRepo: QuotaRepository,
  ) {}

  @Transactional()
  async submission(draftId: string): Promise<Invoice> {
    // All operations in same transaction
    const draft = await this.draftRepo.findById(draftId);

    const invoice = await this.invoiceRepo.create({
      items: draft.items,
      total: draft.total,
    });

    await this.quotaRepo.decrementQuota(draft.items);

    await this.draftRepo.delete(draftId);

    return invoice;
    // If any operation fails, everything rolls back
  }
}
```

## Kernel Integration

`Kernel` uses `TransactionManager` internally:

```typescript
// executeScript() wraps in transaction
await kernel.executeScript(async (params, services) => {
  // This is inside a transaction
  await services.repository.document.create(params.document);
  await services.repository.quotaLevel.create(params.quota);
}, input);

// executeScriptReadOnly() does not wrap
await kernel.executeScriptReadOnly(
  async (params, services) => {
    // Direct database access
    return services.repository.document.findById(params.id);
  },
  { id: documentId },
);
```

## Recommendations

### 1. Always Use getConnection()

```typescript
// Good
async findById(id: string) {
  return this.txManager.getConnection()
    .select()
    .from(documents)
    .where(eq(documents.id, id));
}

// Bad: direct db access ignores transaction context
async findById(id: string) {
  return this.db
    .select()
    .from(documents)
    .where(eq(documents.id, id));
}
```

### 2. Mark Write Methods with @Transactional

```typescript
class DocumentRepository {
  @Transactional()
  async create(data: NewDocument) { ... }

  @Transactional()
  async update(id: string, data: Partial<Document>) { ... }

  @Transactional()
  async delete(id: string) { ... }

  @ReadOnly()
  async findById(id: string) { ... }

  @ReadOnly()
  async findAll() { ... }
}
```

### 3. Use SELECT FOR UPDATE for Concurrent Access

```typescript
@Transactional()
async reserveQuota(documentId: string, quantity: number): Promise<void> {
  // Lock the row for update
  const [quota] = await this.connection
    .select()
    .from(quotaLevels)
    .where(eq(quotaLevels.documentId, documentId))
    .for("update");

  if (quota.available < quantity) {
    throw new FatalError("Insufficient quota");
  }

  await this.connection
    .update(quotaLevels)
    .set({
      available: sql`${quotaLevels.available} - ${quantity}`,
      reserved: sql`${quotaLevels.reserved} + ${quantity}`,
    })
    .where(eq(quotaLevels.documentId, documentId));
}
```

### 4. Handle Transaction Errors

```typescript
try {
  await kernel.executeScript(createInvoiceScript, input);
} catch (error) {
  // Transaction already rolled back automatically
  if (error instanceof FatalError) {
    logger.error({ error }, "Invoice creation failed");
  }
  throw error;
}
```

## Debugging Transactions

```typescript
// Check transaction state
const inTx = TransactionManager.isInTransaction();
const depth = TransactionManager.getDepth();
const currentTx = TransactionManager.getCurrent();

logger.debug(
  {
    inTransaction: inTx,
    depth,
    hasTx: currentTx !== null,
  },
  "Transaction state",
);
```

## Type Definitions

```typescript
import type { TransactionalDatabase, TransactionManagerOptions } from "@zaytra/service-runtime";

// Generic transaction manager
class TransactionManager<TDb extends TransactionalDatabase> {
  constructor(db: TDb, options?: TransactionManagerOptions);
  getConnection(): TDb | Transaction<TDb>;
  run<T>(fn: () => Promise<T>): Promise<T>;
  runReadOnly<T>(fn: () => Promise<T>): Promise<T>;

  static isInTransaction(): boolean;
  static getDepth(): number;
  static getCurrent<Tx>(): Tx | null;
}
```

## Related documentation

- [[specs/docs/packages/service-runtime/kernel]] — Kernel transaction script execution
- [[specs/docs/packages/drizzle-query/index|Drizzle Query]] — Drizzle ORM query patterns
- [[specs/docs/packages/service-runtime/decorators]] — @Transactional and @ReadOnly decorators
