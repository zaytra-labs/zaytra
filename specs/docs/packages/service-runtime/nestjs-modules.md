---
tags:
  - service-runtime
  - nestjs
  - module
  - dependency-injection
related:
  - service-runtime/index
  - service-runtime/service-broker
  - service-runtime/kernel
  - dbos
---

# NestJS modules

NestJS module configuration for the service-runtime infrastructure.

## Overview

The shared kernel provides four core NestJS modules:

| Module             | Scope   | Purpose                                     |
| ------------------ | ------- | ------------------------------------------- |
| `BrokerCoreModule` | Global  | Shared ActionRegistry for all services      |
| `BrokerModule`     | Feature | Service-specific ServiceBroker instance     |
| `DatabaseModule`   | Global  | PostgreSQL connection pool with Drizzle ORM |
| `WorkflowModule`   | Global  | DBOS durable workflow engine                |

## BrokerCoreModule

A global module that provides the shared `ActionRegistry`. Import it once into the root module
(usually `BootstrapModule`).

### Configuration

```typescript
import { BrokerCoreModule } from "@zaytra/service-runtime";

@Module({
  imports: [
    BrokerCoreModule.forRoot(), // Global, import once
  ],
})
export class BootstrapModule {}
```

### What it provides

- **ActionRegistry** — Central registry for all service actions
- **WorkflowRegistry** — Registry for workflows and sagas (from `@zaytra/workflow-runtime`)

`ActionRegistry` is a singleton that stores all registered actions across all services. When
`BrokerModule.forFeature()` is imported, this shared registry is used.

### Architecture

```
┌─────────────────────────────────────────────────────┐
│                  BrokerCoreModule                   │
│                    (Global)                         │
├─────────────────────────────────────────────────────┤
│                                                     │
│  ┌───────────────────────────────────────────┐      │
│  │            ActionRegistry                  │      │
│  │  - Map<actionName, handler>                │      │
│  │  - Map<actionName, metadata>               │      │
│  └───────────────────────────────────────────┘      │
│                                                     │
│  ┌───────────────────────────────────────────┐      │
│  │           WorkflowRegistry                 │      │
│  │  - Map<workflowName, handler>              │      │
│  │  - Map<sagaName, handler>                  │      │
│  └───────────────────────────────────────────┘      │
│                                                     │
└─────────────────────────────────────────────────────┘
```

## BrokerModule

A feature module that provides a service-specific `ServiceBroker`. Import it into each service's
module.

### Configuration

```typescript
import { BrokerModule, InjectBroker, ServiceBroker } from "@zaytra/service-runtime";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "quota" })],
  providers: [QuotaActions, QuotaService],
})
export class QuotaModule {}
```

### Injection

Use the `@InjectBroker(serviceName)` decorator to inject the broker:

```typescript
import { Injectable } from "@nestjs/common";
import { InjectBroker, ServiceBroker } from "@zaytra/service-runtime";

@Injectable()
class QuotaService {
  constructor(@InjectBroker("quota") private broker: ServiceBroker) {}

  async reserveQuota(documentId: string, quantity: number) {
    // Call action in another service
    const document = await this.broker.call<Document>("documents.getDocument", { id: documentId });

    // ... reservation logic
  }
}
```

### Options

```typescript
interface BrokerModuleOptions {
  serviceName: string; // Service identifier (e.g., "quota", "documents")
}
```

`serviceName` is used as the action name prefix. If you register the `getQuota` action in the
`quota` service, the full action name is `quota.getQuota`.

## DatabaseModule

A global module that provides a PostgreSQL connection pool with Drizzle ORM integration.

### Configuration

```typescript
import { DatabaseModule } from "@zaytra/service-runtime";

@Module({
  imports: [
    DatabaseModule.forRoot({
      db: {
        host: "localhost",
        port: 5432,
        database: "zaytra",
        user: "postgres",
        password: "password",
      },
      pool: {
        max: 20, // Maximum connections
        idle_timeout: 20, // Seconds before idle connection is closed
        connect_timeout: 30, // Connection timeout in seconds
      },
    }),
  ],
})
export class AppModule {}
```

### Async Configuration

```typescript
import { DatabaseModule } from "@zaytra/service-runtime";
import { ConfigService } from "@nestjs/config";

@Module({
  imports: [
    DatabaseModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        db: {
          host: config.get("DB_HOST"),
          port: config.get("DB_PORT"),
          database: config.get("DB_NAME"),
          user: config.get("DB_USER"),
          password: config.get("DB_PASSWORD"),
        },
        pool: {
          max: config.get("DB_POOL_MAX", 20),
          idle_timeout: config.get("DB_IDLE_TIMEOUT", 20),
          connect_timeout: config.get("DB_CONNECT_TIMEOUT", 30),
        },
      }),
    }),
  ],
})
export class AppModule {}
```

### Injection

Use `@InjectDatabaseClient()` to inject the shared `node-postgres` pool:

```typescript
import { InjectDatabaseClient, DatabaseClient } from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";

@Injectable()
class DocumentRepository {
  private db: DrizzleDatabase;

  constructor(@InjectDatabaseClient() client: DatabaseClient) {
    this.db = drizzle({ client, schema });
  }
}
```

### Options

```typescript
interface DatabaseModuleOptions {
  db: {
    host: string;
    port: number;
    database: string;
    user: string;
    password: string;
    schema?: string | null;
  };
  pool?: {
    min?: number; // Default: 0; on startup the shared pool is warmed up to the minimum
    max?: number; // Default: 10
    idle_timeout?: number; // Default: 20
    connect_timeout?: number; // Default: 30
    max_lifetime?: number; // Default: 1800
  };
}
```

### Pool resilience and diagnostics

- The node-postgres pool listens for errors only on idle connections.
  `observePoolErrors(pool, onError)` also attaches a handler to every checked-out connection: a
  socket drop during a transaction rejects the query Promise and is logged, but does not terminate
  the process through an unhandled `error`. Queries are not retried. The function is used by
  `DatabaseModule` (shared and transactional pools) and by dedicated pools of `defineService`
  services (`createServiceDatabase`).
- `pool.min` (`database.pool_min` in the config) sets the minimum of the shared pool. On module
  startup, `warmPool` concurrently opens that many connections and returns them to the pool: a
  sequential `connect` would reuse a single one. An error on any connection stops startup; already
  opened connections are returned to the pool.
- `isUniqueViolation(error, constraint?)` looks for PostgreSQL code `23505` along the `cause` chain
  of a driver or DBOS error, optionally only for a single constraint.

### Per-operation SQL counter

The diagnostic counter is enabled by the `ZAYTRA_SQL_COUNTER` variable (`1`, `true`; `0`, `false`,
`off` and an empty value disable it). It is meant for finding N+1 queries and is not intended to run
permanently on stage.

- When the counter is enabled, `DatabaseModule` and `createServiceDatabase` instrument their pools
  (`instrumentPgPool`). `pool.query` is counted at the call site, an explicit `pool.connect()` until
  `release()` of the checked-out client. Clients with `query`, `exec` and `transaction` (PGlite in
  tests) are instrumented by `instrumentSqlClient`.
- `runtimeServerExtensions` adds a Fastify extension to every HTTP server (built-in Nest services
  and `defineService` services): one counter per request, labeled with the GraphQL operation name.
  An internal hop of the same operation that arrives within an existing counter continues it.
- After the response, the counter logs `SQL statements per operation`: the number of statements and
  rows, the approximate row volume, total, active and maximum time, and up to 20 sources. A source
  is the leading SQL comment (`/* apps:installations */ SELECT ...`) or the verb and the first
  table. Outside production, the total is also sent in the `x-zaytra-sql-count` response header;
  production only writes the log so as not to reveal the backend internals to the client.
- In tests, `withSqlCounter(label, fn)` returns the result and the counter; `countBySourcePrefix`
  counts statements of sources with a given prefix.

## WorkflowModule

A global module that provides the DBOS durable workflow engine. Re-exported from
`@zaytra/workflow-runtime`.

### Configuration

```typescript
import { WorkflowModule } from "@zaytra/service-runtime";

@Module({
  imports: [
    WorkflowModule.forRoot({
      dbosDatabaseUrl: process.env.DBOS_DATABASE_URL,
      name: "zaytra",
    }),
  ],
})
export class AppModule {}
```

### Async Configuration

```typescript
import { WorkflowModule } from "@zaytra/service-runtime";
import { ConfigService } from "@nestjs/config";

@Module({
  imports: [
    WorkflowModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        dbosDatabaseUrl: config.get("DBOS_DATABASE_URL"),
        name: config.get("DBOS_APP_NAME", "zaytra"),
        debugMode: config.get("NODE_ENV") === "development",
      }),
    }),
  ],
})
export class AppModule {}
```

### Options

```typescript
interface WorkflowModuleOptions {
  dbosDatabaseUrl: string; // PostgreSQL connection string for DBOS system state
  name: string; // Application name
  debugMode?: boolean; // Enable debug logging
}
```

### Integration with Broker

`WorkflowModule` integrates with `ServiceBroker` through `WorkflowRegistry`. Workflows defined via
`BrokerWorkflows` and sagas defined via `BrokerSaga` are registered automatically and can be started
via `broker.runWorkflow()` or `broker.runSaga()`.

```typescript
// Workflow execution via broker
await broker.runWorkflow<InvoiceResult>(
  "invoices.createInvoice",
  { items },
  { source: "workflow", workflowId: "parent-123", stepId: "createInvoice" },
);

// Saga execution via broker
await broker.runSaga<InvoiceResult>(
  "invoices.processInvoice",
  { invoiceId },
  { source: "content", resourceId: invoiceId, operation: "processInvoice" },
);
```

## Complete Bootstrap Example

```typescript
// bootstrap.module.ts
import { BrokerCoreModule, DatabaseModule, WorkflowModule } from "@zaytra/service-runtime";

@Module({
  imports: [
    // Global modules (import once)
    BrokerCoreModule.forRoot(),
    DatabaseModule.forRoot({
      db: {
        host: process.env.DB_HOST,
        port: parseInt(process.env.DB_PORT),
        database: process.env.DB_NAME,
        user: process.env.DB_USER,
        password: process.env.DB_PASSWORD,
      },
      pool: { max: 20 },
    }),
    WorkflowModule.forRoot({
      dbosDatabaseUrl: process.env.DBOS_DATABASE_URL,
      name: "zaytra",
    }),

    // Feature modules
    DocumentsModule,
    QuotaModule,
    InvoicesModule,
  ],
})
export class BootstrapModule {}

// quota.module.ts
import { BrokerModule } from "@zaytra/service-runtime";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "quota" })],
  providers: [QuotaActions, QuotaEventHandlers, QuotaReservationWorkflow, QuotaRepository],
})
export class QuotaModule {}
```

## Related documentation

- [[specs/docs/packages/service-runtime/service-broker]] — ServiceBroker API reference
- [[specs/docs/packages/service-runtime/kernel]] — Kernel and transaction scripts
- [[specs/docs/packages/workflow-runtime/index|DBOS]] — DBOS workflow engine details
