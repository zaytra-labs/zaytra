---
tags:
  - service-runtime
  - microkernel
  - transaction-script
  - pattern
related:
  - service-runtime/index
  - service-runtime/service-broker
  - service-runtime/transaction-manager
---

# Kernel

Microkernel class for executing transaction scripts with automatic transaction management.

## Overview

The `Kernel` class is the core execution engine that:

1. Provides a **service container** with broker, logger, and custom services
2. Executes **transaction scripts** — functions that receive services and context
3. Automatically wraps write operations in **database transactions**
4. Propagates **context** (requestId, projectId, metadata) through the call stack

## Transaction Script Pattern

A transaction script is a pure function that:

- Receives input parameters, services, and execution context
- Performs business logic using injected services
- Returns a result or throws an error

```typescript
type TransactionScript<TParams, TResult, TServices> = (
  params: TParams,
  services: TServices,
  context?: ScriptContext,
) => Promise<TResult>;
```

### Why Transaction Scripts?

| Benefit                  | Description                       |
| ------------------------ | --------------------------------- |
| **Simplicity**           | Business logic is just a function |
| **Testability**          | Easy to test with mock services   |
| **Composability**        | Scripts can call other scripts    |
| **Transaction Safety**   | Automatic commit/rollback         |
| **Dependency Injection** | Services provided via container   |

## Creating a Kernel

```typescript
import { Kernel, type BaseKernelServices, type Logger } from "@zaytra/service-runtime";

// Define extended services
interface QuotaServices extends BaseKernelServices {
  readonly repository: QuotaRepository;
  readonly quotaPolicy: QuotaPolicy;
}

// Create kernel instance
const kernel = new Kernel<QuotaServices>(
  broker, // ServiceBroker instance
  logger, // Logger instance
  {
    repository: quotaRepository,
    quotaPolicy: quotaPolicy,
  },
);
```

### Base Services

Every kernel provides the following base services:

```typescript
interface BaseKernelServices {
  readonly broker: ServiceBroker;
  readonly logger: Logger;
}
```

Extend this interface to add your own services (repositories, domain services, etc.).

## Executing Scripts

### Write Operations (with transaction)

Use `executeScript()` for operations that modify data:

```typescript
const createDocument: TransactionScript<CreateDocumentInput, Document, QuotaServices> = async (
  params,
  services,
  context,
) => {
  services.logger.info({ requestId: context?.requestId }, "Creating document");

  // All database operations are in a transaction
  const document = await services.repository.document.create(params);
  await services.repository.quotaLevel.create({
    documentId: document.id,
    available: params.initialQuota ?? 0,
  });

  return document;
};

// Execute (auto-wrapped in transaction)
const document = await kernel.executeScript(createDocument, {
  title: "New Document",
  initialQuota: 100,
});
```

**Transaction behavior:**

- Starts transaction before script execution
- Commits on successful completion
- Rolls back on any error

### Read Operations (no transaction)

Use `executeScriptReadOnly()` for queries:

```typescript
const getDocumentWithQuota: TransactionScript<
  { id: string },
  DocumentWithQuota,
  QuotaServices
> = async (params, services) => {
  const document = await services.repository.document.findById(params.id);
  if (!document) throw new KernelError("Document not found", "DOCUMENT_NOT_FOUND");

  const quota = await services.repository.quotaLevel.getByDocumentId(params.id);
  return { ...document, quota };
};

// Execute without transaction overhead
const result = await kernel.executeScriptReadOnly(getDocumentWithQuota, { id: "prod_123" });
```

### With Context

Pass the execution context for tracing and multi-tenancy:

```typescript
const context: ScriptContext = {
  requestId: "req_abc123",
  projectId: "proj_xyz",
  startTime: Date.now(),
  metadata: {
    userId: "user_123",
    source: "api",
  },
};

const result = await kernel.executeScript(createDocument, documentInput, context);
```

## ScriptContext

The execution context passed to all scripts:

```typescript
interface ScriptContext {
  readonly requestId?: string; // Correlation ID for tracing
  readonly projectId?: string; // Multi-tenant project identifier
  readonly startTime: number; // Execution start timestamp
  readonly metadata?: Record<string, unknown>; // Custom metadata
}
```

### Using Context in Scripts

```typescript
const processInvoice: TransactionScript<InvoiceInput, Invoice, InvoiceServices> = async (
  params,
  services,
  context,
) => {
  const { logger, broker, repository } = services;

  // Log with context
  logger.info(
    {
      requestId: context?.requestId,
      projectId: context?.projectId,
      invoiceId: params.invoiceId,
    },
    "Processing invoice",
  );

  // Pass context to other service calls
  const quota = await broker.call("quota.reserveQuota", {
    items: params.items,
    projectId: context?.projectId,
  });

  // Track timing
  const elapsed = Date.now() - (context?.startTime ?? Date.now());
  logger.info({ elapsed }, "Invoice processing completed");

  return repository.invoice.create(params);
};
```

## Composing Scripts

Scripts can call other scripts using the same transaction:

```typescript
const createDocumentWithVersions: TransactionScript<
  CreateDocumentWithVersionsInput,
  Document,
  DocumentsServices
> = async (params, services, context) => {
  // Create main document
  const document = await services.kernel.executeScript(createDocument, params.document, context);

  // Create versions (same transaction)
  for (const version of params.versions) {
    await services.kernel.executeScript(
      createVersion,
      { ...version, documentId: document.id },
      context,
    );
  }

  return document;
};
```

Because `TransactionManager` uses `AsyncLocalStorage`, nested script calls use the same transaction.

## Type Definitions

### Full Type Exports

```typescript
import type {
  // Core types
  Logger,
  BaseKernelServices,
  KernelServices,
  TransactionScript,
  ScriptContext,
  ScriptResult,

  // Kernel configuration
  KernelConfig,
} from "@zaytra/service-runtime";
```

### Logger Interface

```typescript
interface Logger {
  info(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  debug(obj: object, msg?: string): void;
  trace(obj: object, msg?: string): void;
}
```

## Recommendations

### 1. Keep Scripts Focused

Each script should do one thing well:

```typescript
// Good: focused scripts
const createDocument = async (params, services) => { ... };
const addQuotaLevel = async (params, services) => { ... };
const updateDocumentAmount = async (params, services) => { ... };

// Bad: script doing too much
const createDocumentWithQuotaAndAmount = async (params, services) => { ... };
```

### 2. Use Services, Not Direct Dependencies

```typescript
// Good: uses injected services
const getDocument = async (params, services) => {
  return services.repository.document.findById(params.id);
};

// Bad: direct import
import { documentRepository } from "./repository";
const getDocument = async (params) => {
  return documentRepository.findById(params.id);
};
```

### 3. Handle Errors Appropriately

```typescript
const reserveQuota = async (params, services) => {
  const quota = await services.repository.quotaLevel.get(params.documentId);

  if (!quota) {
    throw new KernelError("Quota not found", "QUOTA_NOT_FOUND", {
      documentId: params.documentId,
    });
  }

  if (quota.available < params.quantity) {
    throw new FatalError("Insufficient quota", undefined, "INSUFFICIENT_QUOTA");
  }

  return services.repository.quotaLevel.reserve(params);
};
```

### 4. Log with Context

```typescript
const processInvoice = async (params, services, context) => {
  services.logger.info(
    {
      requestId: context?.requestId,
      invoiceId: params.invoiceId,
      items: params.items.length,
    },
    "Starting invoice processing",
  );

  // ... processing

  services.logger.info(
    {
      requestId: context?.requestId,
      invoiceId: params.invoiceId,
      duration: Date.now() - context.startTime,
    },
    "Invoice processing completed",
  );
};
```

## Related documentation

- [[specs/docs/packages/service-runtime/service-broker]] — ServiceBroker for inter-service calls
- [[specs/docs/packages/service-runtime/transaction-manager]] — Transaction management details
- [[specs/docs/packages/service-runtime/errors]] — Error classes for scripts
