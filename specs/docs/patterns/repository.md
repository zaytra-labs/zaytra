---
tags:
  - pattern
  - repository
  - database
  - drizzle
related:
  - drizzle-query/index
  - specs/docs/patterns/dataloader
  - specs/docs/architecture/service-structure
---

# Repository pattern

Repositories provide a data access layer with automatic support for transactions and multi-tenancy.

## Overview

| Aspect        | Description                              |
| ------------- | ---------------------------------------- |
| ORM           | Drizzle ORM                              |
| Base Class    | `BaseRepository`                         |
| Aggregator    | `Repository` class                       |
| Transactions  | Via `TransactionManager`                 |
| Multi-tenancy | Auto-filtered by `projectId` (projectId) |

## BaseRepository

The base class that provides access to the connection and context:

```typescript
// repositories/BaseRepository.ts

import type { TransactionManager } from "@zaytra/service-runtime";
import { getContext, type ServiceContext } from "../context/index.js";
import type { Database } from "../infrastructure/db/database";

export abstract class BaseRepository {
  constructor(
    protected readonly db: Database,
    protected readonly txManager: TransactionManager<Database>,
  ) {}

  /**
   * Get active connection (transaction if in tx, otherwise db).
   * ALL queries ought to use this getter instead of this.db
   */
  protected get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  /**
   * Get current service context from async local storage.
   */
  protected get ctx(): ServiceContext {
    return getContext();
  }

  /**
   * Get projectId from context (for multi-tenancy).
   */
  protected get projectId(): string {
    return this.ctx.project.id;
  }
}
```

## Entity repository

Example repository implementation:

```typescript
// repositories/region/RegionRepository.ts

import { and, eq, inArray, count } from "drizzle-orm";
import { BaseRepository } from "../BaseRepository.js";
import { regions, type Region, type NewRegion } from "../models/index.js";

export class RegionRepository extends BaseRepository {
  // ============ CRUD ============

  async exists(id: string): Promise<boolean> {
    const result = await this.connection
      .select({ id: regions.id })
      .from(regions)
      .where(and(eq(regions.projectId, this.projectId), eq(regions.id, id)))
      .limit(1);
    return result.length > 0;
  }

  async findById(id: string): Promise<Region | null> {
    const result = await this.connection
      .select()
      .from(regions)
      .where(and(eq(regions.projectId, this.projectId), eq(regions.id, id)))
      .limit(1);
    return result[0] ?? null;
  }

  async getAll(limit?: number): Promise<Region[]> {
    const query = this.connection
      .select()
      .from(regions)
      .where(eq(regions.projectId, this.projectId))
      .orderBy(regions.createdAt);

    if (limit) {
      return query.limit(limit);
    }
    return query;
  }

  async count(): Promise<number> {
    const result = await this.connection
      .select({ count: count() })
      .from(regions)
      .where(eq(regions.projectId, this.projectId));
    return result[0]?.count ?? 0;
  }

  async create(data: { code: string; name: string; isDefault?: boolean }): Promise<Region> {
    const id = await this.generateUuidV7();
    const now = new Date().toISOString();

    const newRegion: NewRegion = {
      projectId: this.projectId,
      id,
      code: data.code,
      name: data.name,
      isDefault: data.isDefault ?? false,
      createdAt: now,
      updatedAt: now,
    };

    const result = await this.connection.insert(regions).values(newRegion).returning();

    return result[0];
  }

  async update(
    id: string,
    data: { code?: string; name?: string; isDefault?: boolean },
  ): Promise<Region | null> {
    const updateData: Partial<NewRegion> = {
      updatedAt: new Date().toISOString(),
    };

    if (data.code !== undefined) updateData.code = data.code;
    if (data.name !== undefined) updateData.name = data.name;
    if (data.isDefault !== undefined) updateData.isDefault = data.isDefault;

    const result = await this.connection
      .update(regions)
      .set(updateData)
      .where(and(eq(regions.projectId, this.projectId), eq(regions.id, id)))
      .returning();

    return result[0] ?? null;
  }

  async delete(id: string): Promise<boolean> {
    const result = await this.connection
      .delete(regions)
      .where(and(eq(regions.projectId, this.projectId), eq(regions.id, id)))
      .returning({ id: regions.id });

    return result.length > 0;
  }

  // ============ DataLoader Support ============

  async getByIds(regionIds: readonly string[]): Promise<Region[]> {
    return this.connection
      .select()
      .from(regions)
      .where(and(eq(regions.projectId, this.projectId), inArray(regions.id, [...regionIds])));
  }

  // ============ Business Logic ============

  async findByCode(code: string): Promise<Region | null> {
    const result = await this.connection
      .select()
      .from(regions)
      .where(and(eq(regions.projectId, this.projectId), eq(regions.code, code)))
      .limit(1);
    return result[0] ?? null;
  }

  async clearDefault(): Promise<void> {
    await this.connection
      .update(regions)
      .set({ isDefault: false, updatedAt: new Date().toISOString() })
      .where(and(eq(regions.projectId, this.projectId), eq(regions.isDefault, true)));
  }
}
```

## Repository aggregator

The main `Repository` class aggregates all entity repositories:

```typescript
// repositories/Repository.ts

import { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database";
import { RegionRepository } from "./region/RegionRepository.js";
import { QuotaRepository } from "./quota/QuotaRepository.js";
import { CostRepository } from "./cost/CostRepository.js";

export class Repository {
  public readonly region: RegionRepository;
  public readonly quota: QuotaRepository;
  public readonly cost: CostRepository;
  public readonly txManager: TransactionManager<Database>;

  /**
   * Get current database connection (transaction-aware).
   */
  public get db(): Database {
    return this.txManager.getConnection() as Database;
  }

  private constructor(
    region: RegionRepository,
    quota: QuotaRepository,
    cost: CostRepository,
    txManager: TransactionManager<Database>,
  ) {
    this.region = region;
    this.quota = quota;
    this.cost = cost;
    this.txManager = txManager;
  }

  static async create(config: { db: Database }): Promise<Repository> {
    const { db } = config;
    const txManager = new TransactionManager(db);

    const region = new RegionRepository(db, txManager);
    const quota = new QuotaRepository(db, txManager);
    const cost = new CostRepository(db, txManager);

    return new Repository(region, quota, cost, txManager);
  }
}
```

## Drizzle schema

Define tables in `repositories/models/`:

```typescript
// repositories/models/quota.ts

import {
  uuid,
  varchar,
  text,
  boolean,
  integer,
  timestamp,
  index,
  unique,
  check,
  foreignKey,
} from "drizzle-orm/pg-core";
import { sql } from "drizzle-orm";
import { quotaSchema } from "./schema";

export const regions = quotaSchema.table(
  "regions",
  {
    projectId: uuid("project_id").notNull(),
    id: uuid("id").primaryKey(),
    code: varchar("code", { length: 32 }).notNull(),
    name: text("name").notNull(),
    isDefault: boolean("is_default").notNull().default(false),
    createdAt: timestamp("created_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true, mode: "string" })
      .notNull()
      .defaultNow(),
  },
  (table) => [
    unique("regions_project_id_code_key").on(table.projectId, table.code),
    unique("regions_project_id_id_unique").on(table.projectId, table.id),
  ],
);

// Type inference
export type Region = typeof regions.$inferSelect;
export type NewRegion = typeof regions.$inferInsert;
```

## Connection Queries with drizzle-query

For paginated queries, use `@zaytra/drizzle-query`:

```typescript
import {
  createQuery,
  createRelayQuery,
  type PageInfo,
  type InferRelayInput,
} from "@zaytra/drizzle-query";

// Create relay query builder
export const regionRelayQuery = createRelayQuery(
  createQuery(regions).include(["id"]).maxLimit(100).defaultLimit(20),
  { name: "region", tieBreaker: "id" }
);

export type RegionRelayInput = InferRelayInput<typeof regionRelayQuery>;

// In repository
async getConnection(args: RegionRelayInput): Promise<ConnectionResult> {
  const mergedWhere = {
    _and: [
      { projectId: { _eq: this.projectId } },
      ...(args.where ? [args.where] : []),
    ],
  };

  const [result, totalCount] = await Promise.all([
    regionRelayQuery.execute(this.connection, {
      ...args,
      where: mergedWhere,
      orderBy: args.orderBy ?? [{ field: "createdAt", direction: "desc" }],
    }),
    this.count(),
  ]);

  return {
    edges: result.edges.map((edge) => ({
      cursor: edge.cursor,
      nodeId: edge.node.id,
    })),
    pageInfo: result.pageInfo,
    totalCount,
  };
}
```

## Important patterns

### 1. Always Use `this.connection`

```typescript
// Good: Uses transaction-aware connection
const result = await this.connection.select()...

// Bad: Bypasses transactions
const result = await this.db.select()...
```

### 2. Always Filter by projectId

```typescript
// Good: Multi-tenant safe
.where(and(
  eq(regions.projectId, this.projectId),
  eq(regions.id, id)
))

// Bad: Leaks data across tenants
.where(eq(regions.id, id))
```

### 3. UUID Generation

Generate persisted IDs with the service-owned PostgreSQL UUIDv7 function through the
transaction-aware base repository helper:

```typescript
const id = await this.generateUuidV7();
const ids = await this.generateUuidV7s(items.length);
```

### 4. Timestamp Handling

```typescript
const now = new Date().toISOString();

const entity = {
  createdAt: now,
  updatedAt: now,
};
```

## Standard repository methods

| Method                | Description                          |
| --------------------- | ------------------------------------ |
| `exists(id)`          | Check if entity exists               |
| `findById(id)`        | Get single entity by ID              |
| `getAll(limit?)`      | Get all entities with optional limit |
| `count()`             | Count entities                       |
| `create(data)`        | Create new entity                    |
| `update(id, data)`    | Update entity                        |
| `delete(id)`          | Delete entity                        |
| `getByIds(ids)`       | Batch load for DataLoader            |
| `getConnection(args)` | Paginated query                      |

## See also

- [[specs/docs/packages/drizzle-query/index]] — Query builder package
- [[specs/docs/packages/drizzle-query/cursor-pagination]] — Relay pagination
- [[specs/docs/patterns/dataloader]] — DataLoader integration
- [[specs/docs/packages/service-runtime/transaction-manager]] — Transaction handling

## Caching and durable writers

Repositories use tags from [[specs/docs/patterns/caching]]. A repository transaction manager is
created via `TransactionManager.forService(service, db)`: it accepts only tags of its own service. A
writer declares `@Invalidates` or calls `InvalidationScope.touch` inside any transaction of the
manager (`run`, `@Transactional`, `@TransactionalStep`). In the same transaction the manager bumps
the `cache.tag_versions` versions and writes a `cache.tag_changes` log row; there is no post-commit
delivery, other processes read the log via `LISTEN/NOTIFY` ([[specs/docs/adrs/cache-tag-versions]]).
Tags are written in repository methods, so scripts are covered without changes to each of them.
Repositories do not write versions themselves and do not call Redis from a transaction;
`getCache().invalidate` has been removed. For project ownership, `touchProject` reads the name with
FOR SHARE; a rename returns previousName from the locked UPDATE subquery. Queries use the
transactional connection when it is active, and bypass the cache inside a transaction and workflow.
