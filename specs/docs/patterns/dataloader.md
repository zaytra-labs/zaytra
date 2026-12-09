---
tags:
  - pattern
  - dataloader
  - batching
  - caching
  - n+1
related:
  - specs/docs/packages/graphql-resolver/index
  - specs/docs/patterns/repository
  - specs/docs/architecture/service-structure
---

# DataLoader pattern

DataLoader solves the N+1 problem by batching and caching database queries within a single request.

## Overview

| Aspect   | Description                                                     |
| -------- | --------------------------------------------------------------- |
| Library  | `dataloader` (npm package)                                      |
| Location | `services/{name}/src/loaders/`                                  |
| Scope    | Per-request (created fresh for each GraphQL request)            |
| Purpose  | Batch multiple `.load(id)` calls into single `getByIds()` query |

## Loader Aggregator

The main `Loader` class aggregates all entity loaders:

```typescript
// loaders/Loader.ts

import DataLoader from "dataloader";
import type { Repository } from "../repositories/Repository.js";
import { RegionLoader } from "./RegionLoader.js";
import { QuotaItemLoader } from "./QuotaItemLoader.js";

export class Loader {
  // Region loaders
  public readonly region: DataLoader<string, Region | null>;

  // QuotaItem loaders
  public readonly quotaItem: DataLoader<string, QuotaItem | null>;
  public readonly quotaItemByVersion: DataLoader<string, QuotaItem | null>;

  // Index signature for dynamic access
  [key: string]: DataLoader<any, any>;

  constructor(repository: Repository) {
    const regionLoader = new RegionLoader(repository);
    const quotaItemLoader = new QuotaItemLoader(repository);

    // Region
    this.region = regionLoader.region;

    // QuotaItem
    this.quotaItem = quotaItemLoader.quotaItem;
    this.quotaItemByVersion = quotaItemLoader.quotaItemByVersion;
  }
}
```

## Entity Loader

A dedicated loader for an entity:

```typescript
// loaders/RegionLoader.ts

import DataLoader from "dataloader";
import type { Region } from "../repositories/models/index.js";
import type { Repository } from "../repositories/Repository.js";

export class RegionLoader {
  public readonly region: DataLoader<string, Region | null>;

  constructor(repository: Repository) {
    this.region = new DataLoader<string, Region | null>(async (regionIds) => {
      // 1. Batch query
      const results = await repository.region.getByIds(regionIds);

      // 2. Map results back to input order
      return regionIds.map((id) => results.find((w) => w.id === id) ?? null);
    });
  }
}
```

## Creating a New Loader

### Step 1: Add `getByIds()` to Repository

```typescript
// repositories/region/RegionRepository.ts

async getByIds(regionIds: readonly string[]): Promise<Region[]> {
  return this.connection
    .select()
    .from(regions)
    .where(
      and(
        eq(regions.projectId, this.projectId),
        inArray(regions.id, [...regionIds])
      )
    );
}
```

### Step 2: Create Entity Loader

```typescript
// loaders/RegionLoader.ts

import DataLoader from "dataloader";
import type { Region } from "../repositories/models/index.js";
import type { Repository } from "../repositories/Repository.js";

export class RegionLoader {
  public readonly region: DataLoader<string, Region | null>;

  constructor(repository: Repository) {
    this.region = new DataLoader<string, Region | null>(async (ids) => {
      const results = await repository.region.getByIds(ids);
      return ids.map((id) => results.find((w) => w.id === id) ?? null);
    });
  }
}
```

### Step 3: Register in Loader Aggregator

```typescript
// loaders/Loader.ts

import { RegionLoader } from "./RegionLoader.js";

export class Loader {
  public readonly region: DataLoader<string, Region | null>;

  constructor(repository: Repository) {
    const regionLoader = new RegionLoader(repository);
    this.region = regionLoader.region;
  }
}
```

### Step 4: Use in Resolver

```typescript
// resolvers/admin/RegionResolver.ts

export class RegionResolver extends QuotaType<string, Region | null> {
  async $preload() {
    return this.$ctx.loaders.region.load(this.$props);
  }
}
```

## Multiple Loaders per Entity

Sometimes you need different ways to load an entity:

```typescript
// loaders/QuotaItemLoader.ts

export class QuotaItemLoader {
  // Load by QuotaItem ID
  public readonly quotaItem: DataLoader<string, QuotaItem | null>;

  // Load by Version ID (different lookup key)
  public readonly quotaItemByVersion: DataLoader<string, QuotaItem | null>;

  constructor(repository: Repository) {
    // By ID
    this.quotaItem = new DataLoader<string, QuotaItem | null>(async (ids) => {
      const results = await repository.quotaItem.getByIds(ids);
      return ids.map((id) => results.find((item) => item.id === id) ?? null);
    });

    // By Version ID
    this.quotaItemByVersion = new DataLoader<string, QuotaItem | null>(async (versionIds) => {
      const results = await repository.quotaItem.getByVersionIds(versionIds);
      return versionIds.map(
        (versionId) => results.find((item) => item.versionId === versionId) ?? null,
      );
    });
  }
}
```

## Using Loaders

### In Resolver $preload()

```typescript
export class RegionResolver extends QuotaType<string, Region | null> {
  async $preload() {
    return this.$ctx.loaders.region.load(this.$props);
  }

  // Fields can access this.$data after preload
  code() {
    return this.$data!.code;
  }
}
```

### Direct Access in Resolver Methods

```typescript
export class QuotaResolver extends QuotaType<string, Quota | null> {
  async region() {
    const regionId = this.$data!.regionId;
    const region = await this.$ctx.loaders.region.load(regionId);
    if (!region) return null;
    return new RegionResolver(region.id, this.$ctx);
  }
}
```

### In Federation Resolver

```typescript
export class DocumentVersionFederationResolver extends QuotaType<string> {
  async quotaItem() {
    const item = await this.$ctx.loaders.quotaItemByVersion.load(this.$props);
    if (!item) return null;
    return new QuotaItemResolver(item.id, this.$ctx);
  }
}
```

## DataLoader Options

```typescript
new DataLoader<string, Region | null>(batchFn, {
  // Disable caching (load same key multiple times)
  cache: false,

  // Custom cache key function
  cacheKeyFn: (key) => key.toLowerCase(),

  // Max batch size
  maxBatchSize: 100,

  // Batch scheduling function
  batchScheduleFn: (callback) => setTimeout(callback, 10),
});
```

## Recommendations

### 1. Always Return Results in Key Order

DataLoader requires results to be in the same order as the input keys:

```typescript
// Good
return ids.map((id) => results.find((r) => r.id === id) ?? null);

// Bad - wrong order!
return results;
```

### 2. Handle Missing Items

Return `null` for items that are not found:

```typescript
return ids.map((id) => results.find((r) => r.id === id) ?? null);
```

### 3. One Loader per Request

Loaders are created per request to avoid a shared cache between users:

```typescript
// In context middleware
const loaders = new Loader(kernel.repository);
const context = new ServiceContext({ loaders, ... });
```

### 4. Use Loaders for Related Entities

```typescript
// Good: Use loader
async region() {
  return this.$ctx.loaders.region.load(this.$data!.regionId);
}

// Bad: Direct query (causes N+1)
async region() {
  return this.$ctx.kernel.repository.region.findById(this.$data!.regionId);
}
```

## See also

- [[specs/docs/packages/graphql-resolver/index]] — How resolvers use loaders
- [[specs/docs/patterns/repository]] — Repository getByIds() pattern
- [[specs/docs/architecture/service-structure]] — Where loaders live

## Cached loaders

For the vertical user/project scenario, use `createCachedLoader` from `@zaytra/graphql-resolver`. It
batches calls through DataLoader and passes misses to `cache.getManySettled`: a per-key error
rejects only that key, and the `{ wave }` option merges misses from several loaders of the same
stage. Only complete tagged entries are kept between requests. DataLoader's own memo is disabled for
these reads: expiry, dependencies, and generation are checked by `CacheSession`. After a successful
write, the initiator calls `afterWrite`, which clears the registered loaders. A read from an old
generation may complete for its own waiter, but it does not populate the new memo. Full contract:
[[specs/docs/patterns/caching]].
