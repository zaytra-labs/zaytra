---
tags:
  - package
  - graphql
  - global-id
  - relay
related:
  - graphql-resolver
  - graphql-federation
---

# @zaytra/graphql-global-id

Utilities for creating and parsing Relay-compatible global IDs.

## Overview

A Global ID is a Relay-compatible identifier that uniquely identifies entities in the Zaytra system.
A UUID is encoded as 2 type bytes (big-endian) and 16 UUID bytes, then the whole buffer is converted
to Base64URL without padding. The resulting ID is **24 characters** long and safe for a URL path.
The `zaytra` namespace is implied by the contract and is not transmitted in the bytes.

Numeric codes are pinned explicitly in `packages/graphql-global-id/src/typeCodes.ts`: they must not
be renumbered or reused. The high bit of the header is reserved for string identifiers; valid type
codes are 1 to 32767.

For string and composite keys (for example, Workflow Control) the high bit is set, and the UTF-8
bytes of the original key follow the header. Their length is variable. A UUID always uses the binary
format; the string representation of the same UUID is rejected as non-canonical. Empty keys, unknown
types, corrupted bytes, and the old Base64 format of `gid://...` are rejected.

The codec does not encrypt data. The server and the browser use the same implementation with no
Node.js dependencies.

## Features

- **Encoding** — UUID to a Base64URL Global ID;
- **Normalization** — a Base64URL Global ID or a raw UUID to an internal UUID, with Global ID type
  validation;
- **Validators** — the `@IsGlobalId` and `@IsGlobalIdArray` decorators;
- **Type safety** — the `GlobalIdEntity` enum for platform types and `registerGlobalIdTypes` for
  service types.

## Quick example

```typescript
import {
  encodeGlobalIdByType,
  decodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";

// Encode
const globalId = encodeGlobalIdByType(uuid, GlobalIdEntity.File);

// Decode with type validation
const uuid = decodeGlobalIdByType(globalId, GlobalIdEntity.File);
```

## Documentation

| Topic                                                | Description                              |
| ---------------------------------------------------- | ---------------------------------------- |
| [[specs/docs/packages/graphql-global-id/encoding]]   | encodeGlobalIdByType, composeGlobalId    |
| [[specs/docs/packages/graphql-global-id/decoding]]   | decodeGlobalIdByType, parseGlobalId      |
| [[specs/docs/packages/graphql-global-id/validators]] | @IsGlobalId, @IsGlobalIdArray decorators |
| [[specs/docs/packages/graphql-global-id/entities]]   | GlobalIdEntity enum, all entity types    |

## Related documentation

- [[specs/docs/packages/graphql-resolver/index]] — Global ID in resolvers and the base service
  pattern
