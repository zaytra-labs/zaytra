---
tags:
  - package
  - service-runtime
  - microkernel
  - nestjs
related:
  - dbos
  - rbac
  - drizzle-query
  - graphql-resolver
---

# @zaytra/service-runtime

Microkernel architecture with the Transaction Script pattern for Zaytra microservices.

## Overview

`@zaytra/service-runtime` provides the foundational infrastructure for all Zaytra microservices. It
implements a microkernel architecture where services register actions with a central broker, and
business logic is organized as transaction scripts executed within managed database transactions.

### Core concepts

| Concept                 | Description                                                        |
| ----------------------- | ------------------------------------------------------------------ |
| **Microkernel**         | Central service container with transaction script execution        |
| **Service Broker**      | In-process service communication and action registry               |
| **Transaction Manager** | AsyncLocalStorage-based transaction handling                       |
| **Database Module**     | PostgreSQL connection pooling with Drizzle ORM                     |
| **Decorators**          | `@Action`, `@Policy`, `@ZodSchema` for declarative configuration   |
| **Workflow/Saga**       | Re-exports from `@zaytra/workflow-runtime` with broker integration |

## Architecture

```
┌─────────────────────────────────────────────────────────────────┐
│                      Service Module                              │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  ┌──────────────┐    ┌──────────────┐    ┌──────────────┐       │
│  │   Actions    │    │   Workflows  │    │    Sagas     │       │
│  │ (BrokerActions)│  │(BrokerWorkflows)│ │ (BrokerSaga) │       │
│  └───────┬──────┘    └───────┬──────┘    └───────┬──────┘       │
│          │                   │                   │               │
│          └───────────────────┼───────────────────┘               │
│                              ▼                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                    ServiceBroker                          │   │
│  │  - Action registration & resolution                       │   │
│  │  - Inter-service calls (broker.call)                      │   │
│  │  - Workflow/Saga execution                                │   │
│  └──────────────────────────────────────────────────────────┘   │
│                              │                                   │
│                              ▼                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                       Kernel                              │   │
│  │  - Transaction script execution                           │   │
│  │  - Service container (broker, logger, repository)         │   │
│  │  - Automatic transaction management                       │   │
│  └──────────────────────────────────────────────────────────┘   │
│                              │                                   │
│                              ▼                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                TransactionManager                         │   │
│  │  - AsyncLocalStorage for tx propagation                   │   │
│  │  - Automatic COMMIT/ROLLBACK                              │   │
│  │  - Nested transaction support (reuse)                     │   │
│  └──────────────────────────────────────────────────────────┘   │
│                              │                                   │
│                              ▼                                   │
│  ┌──────────────────────────────────────────────────────────┐   │
│  │                  DatabaseModule                           │   │
│  │  - node-postgres connection pool                            │   │
│  │  - Drizzle ORM integration                                │   │
│  └──────────────────────────────────────────────────────────┘   │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Documentation

| Topic                                                       | Description                                                                                  |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| [[specs/docs/packages/service-runtime/nestjs-modules]]      | NestJS module configuration (BrokerCoreModule, BrokerModule, DatabaseModule, WorkflowModule) |
| [[specs/docs/packages/service-runtime/kernel]]              | Microkernel class and transaction script execution                                           |
| [[specs/docs/packages/service-runtime/service-broker]]      | Inter-service communication and action registry                                              |
| [[specs/docs/packages/service-runtime/transaction-manager]] | Transaction management with AsyncLocalStorage                                                |
| [[specs/docs/packages/service-runtime/decorators]]          | Declarative decorators (@Action, @ZodSchema, @Policy, @EventHandler)                         |
| [[specs/docs/packages/service-runtime/base-classes]]        | Base classes for actions, event handlers, workflows, and sagas                               |
| [[specs/docs/packages/service-runtime/errors]]              | Error classes (KernelError, ValidationError, AuthorizationError)                             |
| [[specs/docs/packages/service-runtime/logging]]             | Logging utilities (NestLogger, BootstrapLogger)                                              |

## Quick start

```typescript
// 1. Import modules in bootstrap
import { BrokerCoreModule, DatabaseModule, WorkflowModule } from "@zaytra/service-runtime";

@Module({
  imports: [
    BrokerCoreModule.forRoot(),
    DatabaseModule.forRoot({ db: { ... }, pool: { ... } }),
    WorkflowModule.forRoot({ dbosDatabaseUrl: "...", name: "zaytra" }),
  ],
})
export class BootstrapModule {}

// 2. Create feature module
@Module({
  imports: [BrokerModule.forFeature({ serviceName: "quota" })],
  providers: [QuotaActions, QuotaRepository],
})
export class QuotaModule {}

// 3. Define actions
@Injectable()
class QuotaActions extends BrokerActions {
  constructor(@InjectBroker("quota") broker: ServiceBroker) {
    super(broker);
  }

  @Action("getQuota")
  async getQuota(params: { documentId: string }) {
    return this.repository.getQuotaLevel(params.documentId);
  }
}
```

## Related documentation

- [[specs/docs/packages/workflow-runtime/index|DBOS]] — Durable workflow/saga engine
- [[specs/docs/packages/rbac/index|RBAC]] — Authorization system
- [[specs/docs/packages/drizzle-query/index|Drizzle Query]] — Query builder for repositories
- [[specs/docs/packages/graphql-resolver/index]] — GraphQL resolver framework
