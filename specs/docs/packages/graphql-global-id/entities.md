---
tags:
  - graphql-global-id
  - entities
  - enum
related:
  - graphql-global-id/index
  - graphql-global-id/encoding
  - graphql-global-id/decoding
  - graphql-global-id/validators
---

# GlobalIdEntity

An enumeration of entity types owned by platform services. Services and Apps built on the platform
do not edit the enum; instead they register their own types via `registerGlobalIdTypes`.

## Usage

```typescript
import { GlobalIdEntity } from "@zaytra/graphql-global-id";

encodeGlobalIdByType(uuid, GlobalIdEntity.File);
decodeGlobalIdByType(globalId, GlobalIdEntity.File);
```

## Platform types by service

| Service          | Types                                                                                                                                                     |
| ---------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IAM              | `User`, `Organization`, `Application`, `ApplicationOAuthClient`, `ApplicationUser`, `ApplicationUserLinkedAccount`, `Role`, `Member`, `ApiKey`, `Session` |
| Media            | `File`, `MediaAssetGroup`, `Bucket`, `CdnConfiguration`, `CdnRoutingRule`, `FileUploadFromUrlJob`                                                         |
| Apps             | `AppInstallation`, `AppCapabilityBinding`, `AppLifecycleOperation`, `AppManifestSnapshot`, `AppInstallationIncident`                                      |
| Workflow Control | `DbosApplication`, `DbosWorkflow`, `DbosExecutor`                                                                                                         |
| Audit            | `AuditEntry`, `AuditComment`, `AuditServiceActor`, `AuditSystemActor`                                                                                     |
| Project          | `Project`, `ProjectLocale`                                                                                                                                |

The value of each enum member equals its name.

## Registering service types

A service or App registers its types when the module loads and extends `GlobalIdTypeRegistry` via
declaration merging next to the call:

```typescript
import { registerGlobalIdTypes } from "@zaytra/graphql-global-id";

declare module "@zaytra/graphql-global-id" {
  interface GlobalIdTypeRegistry {
    Invoice: true;
  }
}

registerGlobalIdTypes({ Invoice: 1000 });
```

Codes below `GLOBAL_ID_REGISTERED_CODE_MIN` (1000) are reserved for the platform. Registering the
same type with the same code again is idempotent; reusing a code or name with a different value is
rejected.

A call in a module registers the type only in the runtime that loads the module. A service whose
types must be known in other runtimes, for example to Audit, which encodes the aggregate and target
IDs of the history, declares them in `contributions.globalIdTypes` of its runtime declaration or
`src/service.ts`. Every runtime registers the contributions of all configured services before
modules load:

```typescript
// services/billing/src/service.ts
export default defineServiceOptions({
  contributions: { globalIdTypes: { Invoice: 1000 } },
});
```

A type has one owner: two services that declare the same type stop the runtime at startup, and an
invalid or taken code is reported with the name of the service.

`isGlobalIdType(type)` tells whether a type is a platform type or registered in the process. Audit
returns the stored ID as it is for a type that is no longer registered, so old history stays
readable after a service is removed.

## GlobalIdType

A union of platform and registered types:

```typescript
type GlobalIdType =
  | (typeof GlobalIdEntity)[keyof typeof GlobalIdEntity]
  | Extract<keyof GlobalIdTypeRegistry, string>;
// "User" | "File" | "Project" | ... | "Invoice"
```

## GLOBAL_ID_NAMESPACE

The fixed namespace for all Global IDs:

```typescript
export const GLOBAL_ID_NAMESPACE = "zaytra" as const;
```

The namespace is not transmitted in the ID bytes; the decoder returns `zaytra`. Numeric codes of
platform types are pinned in `packages/graphql-global-id/src/typeCodes.ts` and do not depend on enum
order.

## Related documentation

- [[specs/docs/packages/graphql-global-id/index]] — Package overview
- [[specs/docs/packages/graphql-global-id/encoding]] — Encoding a UUID into a Global ID
- [[specs/docs/packages/graphql-global-id/decoding]] — Decoding a Global ID into a UUID
- [[specs/docs/packages/graphql-global-id/validators]] — Validation decorators
