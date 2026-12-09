---
tags:
  - service-runtime
  - error
  - exception
  - validation
  - authorization
related:
  - service-runtime/index
  - service-runtime/decorators
  - service-runtime/service-broker
  - graphql-resolver
---

# Error classes

Standard error classes for consistent error handling across all services.

## Overview

| Error class          | Purpose                          | HTTP status | Retryable |
| -------------------- | -------------------------------- | ----------- | --------- |
| `KernelError`        | Domain and business logic errors | 400         | No        |
| `ValidationError`    | Input validation errors          | 400         | No        |
| `AuthorizationError` | Permission denied                | 403         | No        |
| `RetryableError`     | Transient failures               | 503         | Yes       |
| `FatalError`         | Unrecoverable errors             | 500         | No        |

## KernelError

Base class for domain and business logic errors.

### Basic usage

```typescript
import { KernelError } from "@zaytra/service-runtime";

// Simple error
throw new KernelError("Document not found", "DOCUMENT_NOT_FOUND");

// With context data
throw new KernelError("Document not found", "DOCUMENT_NOT_FOUND", { documentId: "prod_123" });

// With cause
try {
  await externalService.call();
} catch (cause) {
  throw new KernelError(
    "External service failed",
    "EXTERNAL_SERVICE_ERROR",
    { service: "quota" },
    cause,
  );
}
```

### Properties

```typescript
class KernelError extends Error {
  readonly code: string; // Error code (e.g., "DOCUMENT_NOT_FOUND")
  readonly context?: object; // Additional context data
  readonly cause?: Error; // Original error

  constructor(message: string, code: string, context?: object, cause?: Error);
}
```

### Common error codes

| Code                 | Description                                   |
| -------------------- | --------------------------------------------- |
| `NOT_FOUND`          | Resource not found                            |
| `ALREADY_EXISTS`     | Resource already exists                       |
| `INVALID_STATE`      | Operation is not allowed in the current state |
| `INSUFFICIENT_QUOTA` | Insufficient quota                            |
| `CHARGE_FAILED`      | Charge could not be performed                 |
| `QUOTA_EXCEEDED`     | Rate limit or quota exceeded                  |

### Usage in actions

```typescript
@Action("getDocument")
async getDocument(params: { id: string }): Promise<Document> {
  const document = await this.repository.findById(params.id);

  if (!document) {
    throw new KernelError(
      `Document with ID ${params.id} not found`,
      "DOCUMENT_NOT_FOUND",
      { documentId: params.id }
    );
  }

  return document;
}
```

### Usage in durable workflows

`KernelError` is the standard application error of a service, but the identity of its JavaScript
class is not part of the durable contract. After `@WorkflowStep()` or `@TransactionalStep()`, the
error may be restored without the `KernelError` prototype. Beyond the durable boundary, the
following are not allowed:

- `error instanceof KernelError`;
- `error as KernelError` and other type assertions without a runtime check;
- manual reconstruction of `KernelError` from `name`, `message` or `code`;
- separate domain-specific error classes and transport helpers for a specific service.

A workflow must use `toOperationError(error)` and make decisions based on the serializable
`OperationError`. `KernelError` itself is created and thrown only inside application code before the
durable boundary. The detailed transactional contract is described in
[[specs/docs/packages/workflow-runtime/transactional-steps]].

## ValidationError

Input validation error. Thrown automatically by the `@ZodSchema` decorator.

### Basic usage

```typescript
import { ValidationError, type UserError } from "@zaytra/service-runtime";

const errors: UserError[] = [
  { code: "INVALID_INPUT", message: "Title is required", field: ["title"] },
  { code: "INVALID_INPUT", message: "Price must be positive", field: ["amount"] },
];

throw new ValidationError(errors);
```

### UserError type

```typescript
interface UserError {
  code: string; // Error code
  message: string; // Human-readable message
  field: string[] | null; // Path to invalid field (null for general errors)
}
```

### Properties

```typescript
class ValidationError extends Error {
  readonly errors: UserError[]; // List of validation errors

  constructor(errors: UserError[]);
}
```

### Catching validation errors

```typescript
try {
  await broker.call("documents.createDocument", {
    title: "",
    amount: -10,
  });
} catch (error) {
  if (error instanceof ValidationError) {
    // Handle validation errors
    for (const err of error.errors) {
      console.log(`${err.field?.join(".")}: ${err.message}`);
    }
    // Output:
    // title: Title is required
    // amount: Price must be positive
  }
}
```

### Manual validation

```typescript
@Action("updateQuota")
async updateQuota(params: UpdateQuotaInput): Promise<QuotaLevel> {
  const errors: UserError[] = [];

  if (params.quantity < 0) {
    errors.push({
      code: "INVALID_INPUT",
      message: "Quantity cannot be negative",
      field: ["quantity"],
    });
  }

  if (params.location && !VALID_LOCATIONS.includes(params.location)) {
    errors.push({
      code: "INVALID_INPUT",
      message: `Invalid location: ${params.location}`,
      field: ["location"],
    });
  }

  if (errors.length > 0) {
    throw new ValidationError(errors);
  }

  return this.quotaService.update(params);
}
```

## AuthorizationError

Permission denied error. Thrown automatically by the `@Policy` decorator.

### Basic usage

```typescript
import { AuthorizationError, type UserError } from "@zaytra/service-runtime";

throw new AuthorizationError(
  [{ code: "FORBIDDEN", message: "Access denied", field: null }],
  "document", // resource
  "delete", // action
);
```

### Properties

```typescript
class AuthorizationError extends Error {
  readonly errors: UserError[];
  readonly resource: string; // Resource being accessed
  readonly action: string; // Action being performed

  constructor(errors: UserError[], resource: string, action: string);
}
```

### Catching Authorization Errors

```typescript
try {
  await broker.call("documents.deleteDocument", {
    id: documentId,
    organizationId: orgId,
  });
} catch (error) {
  if (error instanceof AuthorizationError) {
    console.log(`Cannot ${error.action} ${error.resource}`);
    // Output: Cannot delete document

    // Log for audit
    logger.warn(
      {
        userId: currentUser.id,
        resource: error.resource,
        action: error.action,
        organizationId: orgId,
      },
      "Authorization denied",
    );
  }
}
```

### Custom Authorization Check

```typescript
@Action("transferOwnership")
async transferOwnership(params: TransferInput): Promise<void> {
  const isAdmin = await this.authProvider.hasRole("admin");
  const isOwner = await this.authProvider.isResourceOwner(
    "document",
    params.documentId
  );

  if (!isAdmin && !isOwner) {
    throw new AuthorizationError(
      [{
        code: "FORBIDDEN",
        message: "Only admins or owners can transfer ownership",
        field: null,
      }],
      "document",
      "transferOwnership"
    );
  }

  await this.documentService.transferOwnership(params);
}
```

## RetryableError

Error for transient failures that can be retried.

### Basic Usage

```typescript
import { RetryableError } from "@zaytra/service-runtime";

// Simple retryable error
throw new RetryableError("Service temporarily unavailable");

// With retry hint
throw new RetryableError("Rate limit exceeded", { retryAfterMs: 5000 });

// With cause
try {
  await externalApi.call();
} catch (cause) {
  throw new RetryableError("External API timeout", { retryAfterMs: 1000 }, cause);
}
```

### Properties

```typescript
class RetryableError extends Error {
  readonly retryAfterMs?: number; // Suggested retry delay
  readonly cause?: Error; // Original error

  constructor(message: string, options?: { retryAfterMs?: number }, cause?: Error);
}
```

### Usage in Workflows

```typescript
@WorkflowStep()
private async callExternalService(params: Params): Promise<Result> {
  try {
    return await this.externalClient.call(params);
  } catch (error) {
    if (error.code === "RATE_LIMITED") {
      // Workflow engine will retry this step
      throw new RetryableError(
        "External service rate limited",
        { retryAfterMs: error.retryAfter * 1000 }
      );
    }

    if (error.code === "TIMEOUT") {
      throw new RetryableError("External service timeout");
    }

    // Non-retryable error
    throw new FatalError("External service failed", undefined, error.code);
  }
}
```

## FatalError

Error for unrecoverable failures that should not be retried.

### Basic Usage

```typescript
import { FatalError } from "@zaytra/service-runtime";

// Simple fatal error
throw new FatalError("Invalid configuration");

// With context
throw new FatalError("Invalid document ID format", { documentId: params.id }, "INVALID_ID");

// With cause
try {
  await criticalOperation();
} catch (cause) {
  throw new FatalError(
    "Critical operation failed",
    { operation: "migrate" },
    "MIGRATION_FAILED",
    cause,
  );
}
```

### Properties

```typescript
class FatalError extends Error {
  readonly code?: string; // Error code
  readonly context?: object; // Additional context
  readonly cause?: Error; // Original error

  constructor(message: string, context?: object, code?: string, cause?: Error);
}
```

### Usage in Sagas

```typescript
@SagaStep()
private async processCharge(input: InvoiceInput): Promise<Charge> {
  const result = await this.chargeGateway.charge({
    amount: input.total,
    method: input.chargeMethod,
  });

  if (result.status === "declined") {
    // No point retrying a declined card
    throw new FatalError(
      "Charge declined",
      { reason: result.declineReason },
      "CHARGE_DECLINED"
    );
  }

  if (result.status === "fraud_detected") {
    // Security issue, don't retry
    throw new FatalError(
      "Fraud detected",
      { transactionId: result.transactionId },
      "FRAUD_DETECTED"
    );
  }

  return result;
}
```

## Error handling patterns

### In Service Layer

```typescript
class DocumentService {
  async create(input: CreateDocumentInput): Promise<Document> {
    // Validation
    if (await this.repository.existsByCode(input.code)) {
      throw new KernelError(`Document with CODE ${input.code} already exists`, "CODE_EXISTS", {
        code: input.code,
      });
    }

    // Business logic that might fail transiently
    try {
      await this.searchService.indexDocument(document);
    } catch (error) {
      throw new RetryableError("Failed to index document", { retryAfterMs: 1000 }, error);
    }

    return this.repository.create(input);
  }
}
```

### In GraphQL Resolvers

```typescript
// With @zaytra/graphql-resolver
@Resolver()
class DocumentResolver {
  @Mutation()
  async documentCreate(input: DocumentCreateInput): Promise<DocumentPayload> {
    try {
      const document = await this.broker.call<Document>("documents.createDocument", input);
      return { document, userErrors: [] };
    } catch (error) {
      if (error instanceof ValidationError) {
        return { document: null, userErrors: error.errors };
      }
      if (error instanceof AuthorizationError) {
        return { document: null, userErrors: error.errors };
      }
      if (error instanceof KernelError) {
        return {
          document: null,
          userErrors: [
            {
              code: error.code,
              message: error.message,
              field: null,
            },
          ],
        };
      }
      throw error; // Unexpected error
    }
  }
}
```

### Error Type Guards

```typescript
import {
  KernelError,
  ValidationError,
  AuthorizationError,
  RetryableError,
  FatalError,
} from "@zaytra/service-runtime";

function handleError(error: unknown): void {
  if (error instanceof ValidationError) {
    // Input validation failed
    logValidationErrors(error.errors);
    return;
  }

  if (error instanceof AuthorizationError) {
    // Permission denied
    logAuthorizationDenied(error.resource, error.action);
    return;
  }

  if (error instanceof RetryableError) {
    // Schedule retry
    scheduleRetry(error.retryAfterMs ?? 5000);
    return;
  }

  if (error instanceof FatalError) {
    // Alert and investigate
    alertOnFatalError(error);
    return;
  }

  if (error instanceof KernelError) {
    // Domain error
    logDomainError(error.code, error.context);
    return;
  }

  // Unknown error
  logUnexpectedError(error);
}
```

## Type Definitions

```typescript
import type { UserError } from "@zaytra/service-runtime";

// All error classes
import {
  KernelError,
  ValidationError,
  AuthorizationError,
  RetryableError,
  FatalError,
} from "@zaytra/service-runtime";
```

## Related documentation

- [[specs/docs/packages/service-runtime/decorators]] — @ZodSchema and @Policy that throw these
  errors
- [[specs/docs/packages/service-runtime/service-broker]] — Error propagation across service calls
- [[specs/docs/packages/graphql-resolver/index]] — GraphQL resolver errors and userErrors
