---
id: "gid0"
type: shared
title: GraphQL global identifier encoding
status: verified
implementation:
  - packages/graphql-global-id/src/core.ts
  - packages/graphql-global-id/src/idCodec.ts
  - packages/graphql-global-id/src/typeCodes.ts
---

## Requirements

### BR-gid1 — Global identifiers preserve entity identity

The codec must round-trip supported entity keys and reject values outside its namespace, type
registry and wire format. A typed decode must require the expected entity type.

#### SC-gid1 — UUID keys

A registered entity with a UUID key receives a URL-safe 24-character ID. Decoding the ID returns the
original key and the registered entity type.

#### SC-gid2 — String and composite keys

Encoding and decoding a supported string or composite key preserves its complete value.

#### SC-gid3 — Wrong entity identity

A caller supplies an ID of a different type, an unknown type code or a foreign namespace. The codec
rejects the invalid identity.

#### SC-gid4 — Invalid wire representation

A malformed or legacy representation is rejected instead of yielding a partial key.
