---
tags:
  - graphql-global-id
  - validation
  - decorators
related:
  - graphql-global-id/index
  - graphql-global-id/decoding
  - graphql-global-id/entities
---

# Validators

class-validator decorators that validate and normalize a Global ID or a raw UUID.

## @IsGlobalId

Validates a single Global ID or raw UUID and normalizes it into a UUID.

```typescript
function IsGlobalId(
  options?: ValidationOptions & {
    entityType?: GlobalIdEntity;
  },
): PropertyDecorator;
```

### Features

- converts a Base64 Global ID into the original UUID;
- accepts a raw UUID without additional conversion;
- checks that the result is a valid UUID;
- optionally checks the entity type.

### Usage

```typescript
import { IsGlobalId, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { Expose } from "class-transformer";

class OrganizationMemberInviteDto {
  @Expose()
  @IsGlobalId({
    entityType: GlobalIdEntity.Organization,
    message: "Invalid organization ID format",
  })
  organizationId!: string; // Transformed from base64 to UUID
}
```

### Without an entity type

```typescript
class GenericDto {
  @Expose()
  @IsGlobalId() // Accepts any valid Global ID type or raw UUID
  entityId!: string;
}
```

### Options

| Option       | Type              | Description                        |
| ------------ | ----------------- | ---------------------------------- |
| `entityType` | `GlobalIdEntity?` | Expected entity type               |
| `message`    | `string?`         | Custom error message               |
| `each`       | `boolean?`        | Validate each element (for arrays) |

## @IsGlobalIdArray

Validates an array of Global IDs or raw UUIDs and normalizes its elements.

```typescript
function IsGlobalIdArray(
  options?: ValidationOptions & {
    entityType?: GlobalIdEntity;
  },
): PropertyDecorator;
```

### Features

- converts each Base64 Global ID into a UUID;
- accepts a raw UUID without additional conversion;
- checks that all elements are UUIDs;
- optionally checks the type of all elements.

### Usage

```typescript
import { IsGlobalIdArray, GlobalIdEntity } from "@zaytra/graphql-global-id";

class OrganizationMembersRemoveDto {
  @Expose()
  @IsGlobalId()
  organizationId!: string;

  @Expose()
  @IsGlobalIdArray({ entityType: GlobalIdEntity.Member })
  memberIds!: string[]; // All transformed to UUIDs
}
```

### Mixed types

```typescript
class BulkOperationDto {
  @Expose()
  @IsGlobalIdArray() // Any valid Global ID types or raw UUIDs
  entityIds!: string[];
}
```

## How it works

1. **Transformation phase** — `class-transformer` runs first.
2. **Normalization** — a Global ID is decoded into a UUID, and a raw UUID is kept unchanged, using
   `decodeGlobalIdByType()`.
3. **Validation phase** — `class-validator` checks the UUID format.
4. **Result** — the DTO property contains the original UUID.

```typescript
// Input from API
{
  organizationId: "Z2lkOi8vc2hvcGFuYS9DaGVja291dC8xMjMuLi4=";
}

// After transformation + validation
{
  organizationId: "123e4567-e89b-12d3-a456-426614174000";
}
```

## Practical examples

### Organization DTO

```typescript
export class OrganizationMemberInviteDto {
  @Expose()
  @IsGlobalId({ message: "Invalid organization ID format" })
  organizationId!: string;

  @Expose()
  @IsString()
  @IsNotEmpty()
  code!: string;
}
```

### Updating members

```typescript
export class OrganizationMembersUpdateDto {
  @Expose()
  @IsGlobalId()
  organizationId!: string;

  @Expose()
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => MemberUpdateInput)
  members!: MemberUpdateInput[];
}
```

## Related documentation

- [[specs/docs/packages/graphql-global-id/index]] — Package overview
- [[specs/docs/packages/graphql-global-id/decoding]] — Decoding functions used internally
- [[specs/docs/packages/graphql-global-id/entities]] — Entity type definitions
