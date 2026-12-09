---
tags:
  - pattern
  - federation
  - graphql
  - apollo
related:
  - specs/docs/packages/graphql-resolver/index
  - specs/docs/architecture/service-structure
  - graphql-global-id/index
---

# Federation pattern

GraphQL Federation lets services extend types defined by other services.

## Overview

| Concept            | Description                                 |
| ------------------ | ------------------------------------------- |
| Owning Service     | Service that defines the type with `@key`   |
| Extending Service  | Service that adds fields with `extend type` |
| Reference Resolver | `__resolveReference` to load entity by key  |
| Global ID          | Base64 encoded `{namespace}:{type}:{uuid}`  |

## Schema definition

### Owning Service (Documents)

```graphql
# Documents service defines the type
type DocumentVersion @key(fields: "id") {
  id: ID!
  title: String!
  options: [VersionOption!]!
  document: Document!
}
```

### Extending Service (Quota)

```graphql
# Quota service extends the type
extend type DocumentVersion @key(fields: "id") {
  id: ID!

  """
  The associated quota item.
  """
  quotaItem: QuotaItem

  """
  CODE code from quota.
  """
  code: String

  """
  Physical dimensions.
  """
  dimensions: VersionDimensions

  """
  Physical weight.
  """
  weight: VersionWeight

  """
  Quota levels across regions.
  """
  quota: [RegionQuota!]!

  """
  Whether any quota is available.
  """
  inQuota: Boolean!
}
```

## Resolver federation

Resolver for the extended type:

```typescript
// resolvers/admin/DocumentVersionFederationResolver.ts

import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { QuotaType } from "./QuotaType.js";
import { QuotaItemResolver } from "./QuotaItemResolver.js";
import { QuotaResolver } from "./QuotaResolver.js";

/**
 * Federation resolver for DocumentVersion type.
 *
 * Extends DocumentVersion from Documents Service with quota-related fields.
 *
 * Constructor receives decoded UUID (from __resolveReference).
 */
export class DocumentVersionFederationResolver extends QuotaType<string, Record<string, never>> {
  /**
   * Encode ID for GraphQL response.
   * Returns the same format as the Documents service.
   */
  id() {
    return encodeGlobalIdByType(this.$props, "DocumentVersion");
  }

  /**
   * Get associated QuotaItem.
   */
  async quotaItem() {
    const item = await this.$ctx.loaders.quotaItemByVersion.load(this.$props);
    if (!item) return null;
    return new QuotaItemResolver(item.id, this.$ctx);
  }

  /**
   * CODE from QuotaItem.
   */
  async code() {
    const item = await this.$ctx.loaders.quotaItemByVersion.load(this.$props);
    return item?.code ?? null;
  }

  /**
   * Physical dimensions.
   */
  async dimensions() {
    const dims = await this.$ctx.kernel.repository.physical.getDimensionsByVersionIds([
      this.$props,
    ]);

    const current = dims[0];
    if (!current) return null;

    return {
      widthMm: current.wMm,
      lengthMm: current.lMm,
      heightMm: current.hMm,
      displayUnit: "mm",
    };
  }

  /**
   * Physical weight.
   */
  async weight() {
    const weights = await this.$ctx.kernel.repository.physical.getWeightsByVersionIds([
      this.$props,
    ]);

    const current = weights[0];
    if (!current) return null;

    return {
      weightGrams: current.weightGr,
      displayUnit: "g",
    };
  }

  /**
   * Quota levels across all regions.
   */
  async quota() {
    const quotas = await this.$ctx.kernel.repository.quota.getByVersionId(this.$props);

    return quotas.map((s) => new QuotaResolver(s.id, this.$ctx));
  }

  /**
   * Check if any quota is available.
   */
  async inQuota() {
    const quotas = await this.$ctx.kernel.repository.quota.getByVersionId(this.$props);

    return quotas.some((s) => s.quantityOnHand > 0);
  }
}
```

## Reference resolution

Wiring up the federation resolver:

```typescript
// api/graphql-admin/resolvers/index.ts

import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { DocumentVersionFederationResolver } from "../../../resolvers/admin/DocumentVersionFederationResolver.js";
import type { ServiceContext } from "../../../context/types.js";

export const resolvers = {
  // Federation reference resolvers
  DocumentVersion: {
    __resolveReference: async (reference: { id: string }, context: ServiceContext) => {
      // Decode Global ID to UUID
      const versionId = decodeGlobalIdByType(reference.id, "DocumentVersion");

      // Return resolver instance
      return new DocumentVersionFederationResolver(versionId, context);
    },
  },
};
```

## Working with global IDs

### Encoding

```typescript
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";

// In resolver
id() {
  // For UUID 12345678-1234-1234-1234-123456789012: "AEcSNFZ4EjQSNBI0EjRWeJAS"
  return encodeGlobalIdByType(this.$props, "DocumentVersion");
}
```

### Decoding

```typescript
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";

// In reference resolver
const uuid = decodeGlobalIdByType(globalId, "DocumentVersion");
// Returns: "12345678-1234-1234-1234-123456789012"
```

### Validation

```typescript
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";

// Throws if type doesn't match
const uuid = decodeGlobalIdByType(globalId, "DocumentVersion");

// Without validation (any type)
const uuid = decodeGlobalIdByType(globalId);
```

## Federation directives

| Directive    | Description                                |
| ------------ | ------------------------------------------ |
| `@key`       | Defines entity key field(s)                |
| `@external`  | Field defined in another service           |
| `@provides`  | Fields provided when resolving reference   |
| `@requires`  | Fields needed from other service           |
| `@shareable` | Field can be resolved by multiple services |

Key fields (`@key`) in another subgraph's stub entity are not marked `@external`. In Federation 2 a
subgraph resolves its own key fields itself, and `@external` makes a field unresolvable: supergraph
composition (`@theguild/federation-composition` 0.22 and newer, which the client project gets)
rejects queries that pass through such a stub entity
(`field "User.id" is not resolvable because marked @external`). `@external` remains only for fields
needed by `@requires` or `@provides`.

### Example Schema

```graphql
# Owning service
type Document @key(fields: "id") {
  id: ID!
  title: String!
  versions: [DocumentVersion!]!
}

# Extending service
extend type Document @key(fields: "id") {
  id: ID!

  # New fields added by this service
  totalQuota: Int!
  lowQuotaAlert: Boolean!
}

# Shareable scalar
type VersionDimensions @shareable {
  widthMm: Int!
  heightMm: Int!
  lengthMm: Int!
}
```

## Recommendations

### 1. Always Encode/Decode Global IDs

```typescript
// In resolver - encode for response
id() {
  return encodeGlobalIdByType(this.$props, "DocumentVersion");
}

// In reference resolver - decode from request
const uuid = decodeGlobalIdByType(reference.id, "DocumentVersion");
```

### 2. Use Loaders for Batch Loading

```typescript
// Good: Use loader
async quotaItem() {
  return this.$ctx.loaders.quotaItemByVersion.load(this.$props);
}

// Bad: Direct query per entity
async quotaItem() {
  return this.$ctx.kernel.repository.quotaItem.findByVersionId(this.$props);
}
```

### 3. Return Resolver Instances

```typescript
// Good: Return resolver for nested types
async quota() {
  const quotas = await this.$ctx.kernel.repository.quota.getByVersionId(this.$props);
  return quotas.map((s) => new QuotaResolver(s.id, this.$ctx));
}

// Bad: Return raw data
async quota() {
  return this.$ctx.kernel.repository.quota.getByVersionId(this.$props);
}
```

### 4. Handle Missing Entities

```typescript
async quotaItem() {
  const item = await this.$ctx.loaders.quotaItemByVersion.load(this.$props);
  if (!item) return null;  // Return null, not throw
  return new QuotaItemResolver(item.id, this.$ctx);
}
```

## Moving a localized entity field

The pattern applies when a field of an entity with `@key` must be resolved by another subgraph while
the public schema stays the same. It is done as a single atomic change; otherwise composition fails
(the field exists in two subgraphs without `@override`) or the public schema changes (the field
disappears before it appears at the new owner).

1. **Remove the field from the owner.** The field and its resolver are removed from the owner's SDL.
2. **Add `@inaccessible` original fields to the owner.** Only scalars and already public types: no
   new type may appear in the public schema.
3. **Declare the field in the extension subgraph.** `extend type X @key(fields: "id")`, `id: ID!`,
   the `@external` original fields, and the moved field with `@requires(fields: "...")`.
4. **Copy the description and definition.** The type, arguments, default values, and description are
   taken byte for byte from the committed supergraph; otherwise the public schema changes.

```graphql
# Owner: field removed, original hidden from the public schema
type Document @key(fields: "id") {
  id: ID!
  sourceLocale: LocaleCode! @inaccessible
  sourceTitle: String! @inaccessible
}

# Extension subgraph: the moved field
extend type Document @key(fields: "id") {
  id: ID!
  sourceLocale: LocaleCode! @external
  sourceTitle: String! @external

  """
  Copy of the description from the supergraph.
  """
  title: String! @requires(fields: "sourceLocale sourceTitle")
}
```

Rules:

- The extension subgraph's `__resolveReference` must not return `null`. The
  `@graphql-tools/delegate` patch turns a `null` from `__resolveReference` into a `null` for the
  whole parent. Missing data is a default value or an infrastructure error, but never a `null`
  reference.
- `@override(from:)` is not used for such a move: it is needed only for two resolvers to coexist
  during a staged switchover. If a gradual rollout is needed, progressive override
  (`label: "percent(N)"`) is allowed: `from` is the subgraph name, not the service name; the
  directive is added to `import` in `foundation.graphql`, and `progressiveOverride` is enabled in
  the gateway.
- Moving and `@override` are not possible on interface fields (`OVERRIDE_ON_INTERFACE`).
- Types without `@key` (value types) cannot be moved: the owner resolves their fields itself
  (owner-side loader).
- An extra hop: for an entity from a third subgraph, the query plan gets an additional `_entities`
  call to the owner of the original; this is taken into account in caching.

## Composition

Services are composed with Hive CLI:

```bash
# Export subgraph schemas
zaytra schema --action export

# Compose supergraph
zaytra schema --action compose

# Or both
zaytra schema --action build
```

## See also

- [[specs/docs/packages/graphql-resolver/index]] — Resolver requirements and graphql-resolver API
- [[specs/docs/packages/graphql-global-id/index]] — Global ID encoding/decoding
- [[specs/docs/packages/graphql-global-id/encoding]] — Encoding functions
- [[specs/docs/packages/graphql-global-id/decoding]] — Decoding functions
