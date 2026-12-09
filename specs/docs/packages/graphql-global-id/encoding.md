---
tags:
  - graphql-global-id
  - encoding
related:
  - graphql-global-id/index
  - graphql-global-id/decoding
  - graphql-global-id/entities
---

# Encoding

Functions for encoding a UUID into a Base64URL Global ID.

## encodeGlobalIdByType

The main encoding function. Uses the fixed `zaytra` namespace.

```typescript
function encodeGlobalIdByType(id: string, type: GlobalIdType): string;
```

### Usage

```typescript
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";

const globalId = encodeGlobalIdByType(uuid, GlobalIdEntity.File);
// UUID → 24 Base64URL characters without padding
```

### In resolvers

```typescript
@SubgraphReference()
class FileResolver extends MediaType<string, File> {
  id() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.File);
  }
}
```

### In mappers

```typescript
function mapOrganizationToApi(organization: OrganizationReadView) {
  return {
    id: encodeGlobalIdByType(organization.id, GlobalIdEntity.Organization),
    members: organization.members.map((member) => ({
      id: encodeGlobalIdByType(member.id, GlobalIdEntity.Member),
      // ...
    })),
  };
}
```

### Federation references

```typescript
async avatar() {
  const imageId = await this.$get("image");
  if (!imageId) return null;

  return {
    __typename: "File" as const,
    id: encodeGlobalIdByType(imageId, GlobalIdEntity.File),
  };
}
```

## composeGlobalId

A low-level function. Accepts only the `zaytra` namespace and a registered entity type.

```typescript
function composeGlobalId(namespace: string, typeName: string, id: string): string;
```

### Usage

```typescript
import { composeGlobalId } from "@zaytra/graphql-global-id";

const globalId = composeGlobalId("zaytra", "File", uuid);
```

Prefer `encodeGlobalIdByType()` — it selects the correct namespace automatically.

## encodeGlobalId

An alias for `composeGlobalId()`.

```typescript
function encodeGlobalId(namespace: string, typeName: string, id: string): string;
```

## Related documentation

- [[specs/docs/packages/graphql-global-id/index]] — Package overview
- [[specs/docs/packages/graphql-global-id/decoding]] — Decoding a Global ID back to a UUID
- [[specs/docs/packages/graphql-global-id/entities]] — Entity type definitions
