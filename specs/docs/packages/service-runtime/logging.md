---
tags:
  - service-runtime
  - logging
  - pino
  - nestjs
related:
  - service-runtime/index
  - service-runtime/kernel
---

# Logging

Logging utilities for NestJS services and application bootstrap.

## Wiring the JSON adapter

With `observability.enabled: true` and `observability.logging.enabled: true`, bootstrap wires
`createNestJsonLogger` into the standard Nest Logger. The existing `NestLogger` keeps delegating
calls to the same interface; business code does not change. Fastify uses a child logger of the
shared sink, Hive uses the standard writer. Without opt-in, the regular logger is kept.

The JSON adapter drops non-allowed nested objects, including `params` and arbitrary `context`, and
normalizes errors to a safe diagnostic projection. HTTP and broker correlation are added from the
current scope. Configuration, redaction limits and lifecycle are described in
[[specs/docs/packages/observability/runtime]].

## Overview

| Logger            | Purpose           | Use Case                   |
| ----------------- | ----------------- | -------------------------- |
| `NestLogger`      | Service logging   | Runtime service operations |
| `BootstrapLogger` | Bootstrap logging | Application startup phase  |

Both loggers implement the `Logger` interface expected by the Kernel.

## Logger Interface

```typescript
interface Logger {
  info(obj: object, msg?: string): void;
  error(obj: object, msg?: string): void;
  warn(obj: object, msg?: string): void;
  debug(obj: object, msg?: string): void;
  trace(obj: object, msg?: string): void;
}
```

This interface is compatible with the Pino logger, which is used as the implementation.

## NestLogger

A NestJS Logger adapter that implements the kernel Logger interface.

### Basic Usage

```typescript
import { NestLogger } from "@zaytra/service-runtime";

@Injectable()
class DocumentService {
  private readonly logger = new NestLogger("DocumentService");

  async create(input: CreateDocumentInput): Promise<Document> {
    this.logger.info({ operation: "document.create" }, "Creating document");

    try {
      const document = await this.repository.create(input);
      this.logger.info({ operation: "document.create", result_code: "OK" }, "Document created");
      return document;
    } catch (error) {
      this.logger.error({ error, operation: "document.create" }, "Failed to create document");
      throw error;
    }
  }
}
```

### With Request Context

```typescript
@Injectable()
class InvoiceService {
  private readonly logger = new NestLogger("InvoiceService");

  async processInvoice(invoiceId: string, context: { requestId?: string }): Promise<Invoice> {
    const diagnosticId = createDiagnosticId();
    this.logger.info(
      {
        request_id: context.requestId,
        diagnostic_id: diagnosticId,
        operation: "invoices.process",
      },
      "Processing invoice",
    );

    // ... processing

    this.logger.info(
      {
        request_id: context.requestId,
        diagnostic_id: diagnosticId,
        operation: "invoices.process",
        result_code: "OK",
      },
      "Invoice processed",
    );
  }
}
```

### Log Levels

```typescript
const logger = new NestLogger("MyService");

// Debug: Detailed debugging information
logger.debug({ operation: "invoices.findById" }, "Executing database operation");

// Info: General operational information
logger.info({ operation: "iam.login", result_code: "OK" }, "Login completed");

// Warn: Warning conditions
logger.warn({ retryCount: 3, maxRetries: 5 }, "Retry limit approaching");

// Error: Error conditions
logger.error({ error: err, operation: "example.operation" }, "Operation failed");

// Trace: Very detailed trace information
logger.trace({ operation: "documents.refresh", result_code: "OK" }, "Function executed");
```

### In Kernel Services

```typescript
interface InvoiceServices extends BaseKernelServices {
  readonly repository: InvoiceRepository;
}

const processInvoice: TransactionScript<InvoiceInput, Invoice, InvoiceServices> = async (
  params,
  services,
  context,
) => {
  const { logger, repository } = services;

  logger.info(
    {
      request_id: context?.requestId,
      operation: "invoices.process",
    },
    "Starting invoice processing",
  );

  const invoice = await repository.findById(params.invoiceId);

  if (!invoice) {
    logger.warn(
      {
        request_id: context?.requestId,
        operation: "invoices.process",
        result_code: "INVOICE_NOT_FOUND",
      },
      "Invoice not found",
    );
    throw new KernelError("Invoice not found", "INVOICE_NOT_FOUND");
  }

  logger.info(
    {
      request_id: context?.requestId,
      operation: "invoices.process",
      result_code: "OK",
      itemCount: invoice.items.length,
    },
    "Invoice processing completed",
  );

  return invoice;
};
```

## BootstrapLogger

A logger for the application bootstrap phase, before NestJS DI becomes available.

### Basic Usage

```typescript
import { BootstrapLogger } from "@zaytra/service-runtime";

async function bootstrap() {
  const logger = new BootstrapLogger();

  logger.info("Starting application...");

  try {
    logger.info("Connecting to database...");
    await connectDatabase();
    logger.info("Database connected");

    logger.info("Starting HTTP server...");
    const app = await NestFactory.create(AppModule);
    await app.listen(3000);
    logger.info("Application started on port 3000");
  } catch (error) {
    logger.error("Failed to start application", error);
    process.exit(1);
  }
}
```

### With Context

```typescript
const logger = new BootstrapLogger();

logger.info("Loading configuration...");
const config = loadConfig();

logger.info("Configuration loaded", {
  environment: config.environment,
  port: config.port,
  database: config.database.host,
});

logger.info("Initializing modules...");
for (const module of config.modules) {
  logger.info(`Loading module: ${module.name}`);
  await module.initialize();
}
```

### Error handling

```typescript
const logger = new BootstrapLogger();

try {
  await runMigrations();
} catch (error) {
  logger.error("Migration failed", error);

  if (error.code === "MIGRATION_LOCKED") {
    logger.warn("Another migration is in progress, waiting...");
    await sleep(5000);
    return bootstrap(); // Retry
  }

  throw error;
}
```

## Structured Logging Best Practices

### 1. Always Include Context

```typescript
// Good: includes relevant context
logger.info(
  {
    request_id: "req_123",
    diagnostic_id: "diag_789",
    operation: "invoices.issue",
    result_code: "OK",
  },
  "Invoice issued",
);

// Bad: no context
logger.info({}, "Invoice issued");
```

### 2. Use Consistent Field Names

```typescript
// Recommended field names
interface LogContext {
  request_id?: string; // Correlation ID
  trace_id?: string; // Trace correlation
  diagnostic_id?: string; // Safe identifier for investigation
  operation?: string; // Static operation name
  result_code?: string; // Bounded result code
  duration_ms?: number; // Operation duration in milliseconds
  error?: Error; // Normalized by the shared logger implementation
}
```

### 3. Log at Appropriate Levels

```typescript
// DEBUG: Internal details, development
logger.debug({ operation: "invoices.findById" }, "Executing database operation");

// INFO: Business events, operations
logger.info({ operation: "invoices.create", result_code: "OK" }, "Invoice created");

// WARN: Degraded service, approaching limits
logger.warn({ queueSize: 950, maxSize: 1000 }, "Queue nearly full");

// ERROR: Failures requiring attention
logger.error({ error: err, operation: "charges.capture" }, "Charge failed");
```

### 4. Avoid Logging Sensitive Data

```typescript
// Bad: logs sensitive data
logger.info({ password, creditCard }, "User data");

// Good: log only an allowlisted diagnostic projection
logger.info(
  {
    hasPassword: !!user.password,
    diagnostic_id: diagnosticId,
    operation: "iam.user.inspect",
  },
  "User data",
);
```

Do not pass whole `input`, `output`, request/response bodies, GraphQL variables, SQL text or
parameters to the logger. `userId`, `organizationId`, `projectId`, email, phone, address,
invoice/charge/resource IDs and other entity identifiers are allowed only after a separate privacy
review; `diagnosticId` is used by default. Central redaction remains a second line of defense and
does not make an arbitrary object safe to log.

### 5. Include Timing Information

```typescript
async function processInvoice(invoiceId: string): Promise<Invoice> {
  const startTime = Date.now();

  logger.info({ operation: "invoices.process" }, "Starting invoice processing");

  const invoice = await doProcessing(invoiceId);

  const duration = Date.now() - startTime;
  logger.info(
    { operation: "invoices.process", duration_ms: duration },
    "Invoice processing completed",
  );

  return invoice;
}
```

## Integration with Kernel

The Kernel receives the logger in its constructor:

```typescript
import { Kernel, NestLogger } from "@zaytra/service-runtime";

const logger = new NestLogger("QuotaService");

const kernel = new Kernel<QuotaServices>(
  broker,
  logger, // Logger instance
  {
    repository: quotaRepository,
  },
);

// Logger is available in scripts via services.logger
await kernel.executeScript(
  async (params, services) => {
    services.logger.info({ operation: "quota.document.get" }, "Getting document");
    return services.repository.findById(params.id);
  },
  { id: "prod_123" },
);
```

## Type Definitions

```typescript
import type { Logger } from "@zaytra/service-runtime";
import { NestLogger, BootstrapLogger } from "@zaytra/service-runtime";
```

## Related documentation

- [[specs/docs/packages/service-runtime/index]] — Package overview
- [[specs/docs/packages/service-runtime/kernel]] — Kernel logger integration
