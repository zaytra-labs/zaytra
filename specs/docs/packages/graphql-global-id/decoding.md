---
tags:
  - graphql-global-id
  - decoding
related:
  - graphql-global-id/index
  - graphql-global-id/encoding
  - graphql-global-id/entities
  - graphql-global-id/validators
---

# Decoding

Functions for normalizing a Base64URL Global ID or a raw UUID into an internal UUID.

## decodeGlobalIdByType

The main identifier normalization function, with optional type validation. Accepts a Base64URL
Global ID or an internal UUID. A Global ID is decoded, and a UUID is returned unchanged.

```typescript
function decodeGlobalIdByType(globalId: string, expectedType?: GlobalIdType): string;
```

### Parameters

| Parameter      | Type            | Description                               |
| -------------- | --------------- | ----------------------------------------- |
| `globalId`     | `string`        | A Base64URL Global ID or an internal UUID |
| `expectedType` | `GlobalIdType?` | Expected entity type (optional)           |

### Return value

A string with the original UUID.

### Errors

- the value is neither a UUID nor a valid Global ID;
- Base64URL decoding error;
- invalid format;
- type mismatch (if `expectedType` is passed);
- wrong namespace.

### Usage

```typescript
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";

// With type validation
const uuid = decodeGlobalIdByType(globalId, GlobalIdEntity.Organization);

// Raw UUID is accepted and returned unchanged
const sameUuid = decodeGlobalIdByType(uuid, GlobalIdEntity.Organization);

// Without validation (any type)
const anyUuid = decodeGlobalIdByType(globalId);
```

### In federation references

```typescript
const typeResolvers = {
  ProjectLocale: {
    __resolveReference: async (ref, ctx) => {
      const projectLocaleId = decodeGlobalIdByType(ref.id, GlobalIdEntity.ProjectLocale);
      return ProjectLocaleResolver.load(projectLocaleId, ctx);
    },
  },
};
```

## parseGlobalId

Decodes a value into a full `GlobalId` object with all its parts.

```typescript
function parseGlobalId(globalId: string): GlobalId;
```

### GlobalId interface

```typescript
interface GlobalId {
  namespace: string; // "zaytra"
  typeName: string; // "Organization", "File", etc.
  id: string; // Raw UUID
}
```

### Usage

```typescript
import { parseGlobalId } from "@zaytra/graphql-global-id";

const parsed = parseGlobalId(encodedId);
// {
//   namespace: "zaytra",
//   typeName: "Organization",
//   id: "123e4567-e89b-12d3-a456-426614174000"
// }
```

### When to use

Use `parseGlobalId()` when you need:

- the type name for routing/dispatching;
- namespace validation;
- full metadata.

Use `decodeGlobalIdByType()` when the API accepts a Global ID or a UUID and the internal layer
always needs a UUID. The `expectedType` check applies only to a Global ID; a raw UUID carries no
entity type information.

## decodeGlobalId

Alias for `parseGlobalId()`.

```typescript
function decodeGlobalId(globalId: string): GlobalId;
```

## Format checks

The decoder rejects an unknown type code, padding, whitespace, characters outside Base64URL,
non-canonical trailing bits, a wrong UUID length, corrupted UTF-8, and the old text format.
`parseGlobalId()` returns the `zaytra` namespace, the recovered type, and the internal key. For a
UUID the key is returned in lowercase with hyphens; for a string key the content is preserved.

## Related documentation

- [[specs/docs/packages/graphql-global-id/index]] — Package overview
- [[specs/docs/packages/graphql-global-id/encoding]] — Encoding a UUID into a Global ID
- [[specs/docs/packages/graphql-global-id/entities]] — Entity type definitions
- [[specs/docs/packages/graphql-global-id/validators]] — Validation decorators
