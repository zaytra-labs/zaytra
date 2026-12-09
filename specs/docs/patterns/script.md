---
tags:
  - pattern
  - script
  - mutation
  - business-logic
related:
  - specs/docs/architecture/service-structure
  - specs/docs/packages/graphql-resolver/index
  - service-runtime/decorators
---

# Script pattern (BaseScript)

Scripts encapsulate mutation business logic. They are the preferred way to implement
create/update/delete operations.

## Overview

| Aspect      | Description                             |
| ----------- | --------------------------------------- |
| Purpose     | Encapsulate mutation business logic     |
| Location    | `services/{name}/src/scripts/{entity}/` |
| Base Class  | `BaseScript<TParams, TResult>`          |
| Called From | Resolvers via `kernel.runScript()`      |
| Return Type | `{ entity?, userErrors: UserError[] }`  |

## BaseScript Class

```typescript
export interface UserError {
  message: string;
  field?: string[];
  code?: string;
}

export abstract class BaseScript<TParams, TResult> implements Authorizable {
  readonly authProvider = new AuthProvider();

  protected readonly services: KernelServices;
  protected readonly repository: Repository;
  protected readonly logger: Logger;
  protected readonly workflow: WorkflowRegistry;
  protected readonly txManager: TransactionManager;

  constructor(services: KernelServices);

  // Entry point - wraps execute with error handling
  async run(params: TParams): Promise<TResult>;

  // Override: main business logic
  protected abstract execute(params: TParams): Promise<TResult>;

  // Override: error handling
  protected abstract handleError(error: unknown): TResult;

  // Helpers
  protected get context(): ServiceContext;
  protected getLocale(): string;
  protected getProjectId(): string;
  protected get currentUser(): ContextUser;
  protected executeScript<P, R>(ScriptClass, params: P): Promise<R>;
}
```

## Creating a Script

### 1. Define Input/Output Types

```typescript
// RegionCreateScript.ts

export interface RegionCreateParams {
  readonly code: string;
  readonly name: string;
  readonly isDefault?: boolean;
}

export interface RegionCreateResult {
  region?: Region;
  userErrors: UserError[];
}
```

### 2. Implement Script Class

```typescript
export class RegionCreateScript extends BaseScript<RegionCreateParams, RegionCreateResult> {
  protected async execute(params: RegionCreateParams): Promise<RegionCreateResult> {
    const { code, name, isDefault } = params;

    // 1. Validate business rules
    const existing = await this.repository.region.findByCode(code);
    if (existing) {
      return {
        region: undefined,
        userErrors: [
          {
            message: `Region with code "${code}" already exists`,
            field: ["code"],
            code: "CODE_ALREADY_EXISTS",
          },
        ],
      };
    }

    // 2. Side effects
    if (isDefault) {
      await this.repository.region.clearDefault();
    }

    // 3. Create entity
    const region = await this.repository.region.create({
      code,
      name,
      isDefault: isDefault ?? false,
    });

    // 4. Log success
    this.logger.info({ regionId: region.id }, "Region created");

    // 5. Return result
    return { region, userErrors: [] };
  }

  protected handleError(_error: unknown): RegionCreateResult {
    return {
      region: undefined,
      userErrors: [{ message: "Internal error", code: "INTERNAL_ERROR" }],
    };
  }
}
```

## Calling from Resolver

```typescript
// MutationResolver.ts

@ApolloMutation
export class MutationResolver extends QuotaType<Record<string, never>> {
  quotaMutation() {
    return new QuotaMutationResolver({}, this.$ctx);
  }
}

export class QuotaMutationResolver extends QuotaType<Record<string, never>> {
  @ZodResolver(RegionCreateInputSchema())
  async regionCreate(args: { input: RegionCreateInput }) {
    const result = await this.$ctx.kernel.runScript(RegionCreateScript, {
      code: args.input.code,
      name: args.input.name,
      isDefault: args.input.isDefault ?? undefined,
    });

    return {
      region: result.region ? new RegionResolver(result.region.id, this.$ctx) : null,
      userErrors: result.userErrors,
    };
  }
}
```

## Decorators

### @Transactional

Wrap `execute()` in a database transaction:

```typescript
import { Transactional } from "@zaytra/service-runtime";

export class InvoiceCreateScript extends BaseScript<InvoiceCreateParams, InvoiceCreateResult> {
  @Transactional()
  protected async execute(params: InvoiceCreateParams): Promise<InvoiceCreateResult> {
    // All operations in single transaction
    const invoice = await this.repository.invoice.create(params);
    await this.repository.invoiceItem.createMany(params.items);
    return { invoice, userErrors: [] };
  }
}
```

### @ZodSchema

Validate input before execution:

```typescript
import { ZodSchema } from "@zaytra/service-runtime";
import { z } from "zod";

const regionCreateSchema = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1),
  isDefault: z.boolean().optional(),
});

export class RegionCreateScript extends BaseScript<...> {
  @ZodSchema(regionCreateSchema)
  protected async execute(params: RegionCreateParams) {
    // params already validated
  }
}
```

### @Policy

Authorization check:

```typescript
import { Policy } from "@zaytra/service-runtime";

export class DocumentDeleteScript extends BaseScript<...> implements Authorizable {
  readonly authProvider = new AuthProvider();

  @Policy<DocumentDeleteParams>({
    resource: "document",
    action: "delete",
    organizationId: (_, params) => params.organizationId,
  })
  protected async execute(params: DocumentDeleteParams) {
    // Only executes if authorized
  }
}
```

## Script Composition

Call other scripts from a script:

```typescript
export class DocumentWithVersionsScript extends BaseScript<...> {
  @Transactional()
  protected async execute(params: CreateDocumentWithVersionsParams) {
    // Create document
    const documentResult = await this.executeScript(
      DocumentCreateScript,
      params.document
    );

    if (documentResult.userErrors.length > 0) {
      return documentResult;
    }

    // Create versions
    for (const version of params.versions) {
      await this.executeScript(VersionCreateScript, {
        ...version,
        documentId: documentResult.document!.id,
      });
    }

    return documentResult;
  }
}
```

## Error handling

### Return UserErrors for Business Errors

```typescript
// Don't throw for business validation
if (quota.available < quantity) {
  return {
    reservation: undefined,
    userErrors: [
      {
        message: "Insufficient quota",
        field: ["quantity"],
        code: "INSUFFICIENT_QUOTA",
      },
    ],
  };
}
```

### Throw for System Errors

```typescript
import { KernelError, FatalError } from "@zaytra/service-runtime";

// Throw KernelError for domain errors that ought to stop execution
if (!document) {
  throw new KernelError("Document not found", "DOCUMENT_NOT_FOUND");
}

// Throw FatalError for unrecoverable errors
throw new FatalError("Database connection lost", error);
```

### handleError() Method

```typescript
protected handleError(error: unknown): RegionCreateResult {
  // Handle ValidationError (from @ZodSchema)
  if (error instanceof ValidationError) {
    return {
      region: undefined,
      userErrors: error.errors,
    };
  }

  // Handle AuthorizationError (from @Policy)
  if (error instanceof AuthorizationError) {
    return {
      region: undefined,
      userErrors: error.errors,
    };
  }

  // Generic error
  return {
    region: undefined,
    userErrors: [{ message: "Internal error", code: "INTERNAL_ERROR" }],
  };
}
```

## See also

- [[specs/docs/architecture/service-structure]] — Service folder structure
- [[specs/docs/packages/graphql-resolver/index]] — How resolvers call scripts
- [[specs/docs/packages/service-runtime/decorators]] — @Transactional, @ZodSchema, @Policy
- [[specs/docs/packages/service-runtime/errors]] — Error classes
