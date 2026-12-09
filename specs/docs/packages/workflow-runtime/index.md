---
tags:
  - package
  - dbos
  - workflow
  - saga
  - durable
  - nestjs
related:
  - service-runtime/index
  - service-runtime/service-broker
---

# @zaytra/workflow-runtime

A framework for durable workflows and sagas built on the DBOS SDK, with automatic compensation and
idempotent execution.

## Overview

`@zaytra/workflow-runtime` provides a high-level abstraction over DBOS SDK for building durable
workflows and sagas in NestJS applications.

### Key features

| Feature                             | Description                                               |
| ----------------------------------- | --------------------------------------------------------- |
| **Durable execution**               | Workflows survive crashes and resume from last checkpoint |
| **Workflow and saga compensations** | Automatic compensation of completed steps after a failure |
| **Idempotent operations**           | Deterministic workflow IDs prevent duplicate execution    |
| **Retry policies**                  | Configurable retry with exponential backoff               |
| **NestJS integration**              | Decorators and module for seamless DI                     |

## Documentation

| Topic                                                        | Description                                                       |
| ------------------------------------------------------------ | ----------------------------------------------------------------- |
| [[specs/docs/packages/workflow-runtime/workflows]]           | BaseWorkflow, @Workflow, durable steps and automatic compensation |
| [[specs/docs/packages/workflow-runtime/transactional-steps]] | Atomic database writes and DBOS checkpoints                       |
| [[specs/docs/packages/workflow-runtime/sagas]]               | BaseSaga, @Saga, @SagaStep, automatic compensation                |
| [[specs/docs/packages/workflow-runtime/registry]]            | WorkflowRegistry for starting and monitoring workflows            |
| [[specs/docs/packages/workflow-runtime/idempotency]]         | Three idempotency strategies (client, workflow, content)          |
| [[specs/docs/packages/workflow-runtime/errors]]              | Error classes, retry policies, timeouts                           |

## DBOS SDK

[DBOS SDK](https://docs.dbos.dev/) provides durable execution by persisting workflow state in
PostgreSQL. When a workflow fails or the process crashes, DBOS replays the workflow from the last
checkpoint.

Core DBOS concepts:

| Concept         | Description                                             |
| --------------- | ------------------------------------------------------- |
| **Workflow**    | A function whose execution state is persisted           |
| **Step**        | A unit of work within a workflow (deterministic replay) |
| **Workflow ID** | Unique identifier for idempotent execution              |

## Workflows and Sagas

| Capability     | Workflow                                         | Saga                                   |
| -------------- | ------------------------------------------------ | -------------------------------------- |
| Compensation   | Automatic, by method naming convention           | Automatic, by method naming convention |
| Error handling | Compensation followed by rethrowing the original | Structured compensated/failed result   |
| Use case       | Durable orchestration with typed output          | Distributed transaction with status    |
| Decorator      | `@Workflow`                                      | `@Saga`                                |
| Base class     | `BaseWorkflow`                                   | `BaseSaga`                             |

## Installation

```typescript
import {
  WorkflowModule,
  WorkflowRegistry,
  BaseWorkflow,
  BaseSaga,
  Workflow,
  WorkflowStep,
  TransactionalStep,
  DrizzleDataSource,
  Saga,
  SagaStep,
} from "@zaytra/workflow-runtime";
```

## NestJS module

Configure the DBOS connection in the application module:

```typescript
import { WorkflowModule } from "@zaytra/workflow-runtime";

@Module({
  imports: [
    WorkflowModule.forRoot({
      dbosDatabaseUrl: process.env.DBOS_DATABASE_URL,
      name: "zaytra", // Application name
      schema: "dbos", // PostgreSQL schema for system tables
    }),
  ],
})
export class AppModule {}
```

The module does the following:

- Initializes DBOS on module init (`DBOS.launch()`)
- Provides `WorkflowRegistry` as global injectable
- Shuts down DBOS on module destroy (`DBOS.shutdown()`)

`dbosDatabaseUrl` points to the dedicated workflow system database. It holds the standard DBOS
tables and the `workflow_control` schema. Business tables use the `DatabaseModule` connection; the
local `dbos.transaction_completion` stays in the business database because it is committed
atomically with the domain changes of the transactional step.

## Quick example

```typescript
import { BaseSaga, Saga, SagaStep, WorkflowRegistry } from "@zaytra/workflow-runtime";

@Injectable()
class InvoiceSaga extends BaseSaga<InvoiceInput, InvoiceResult> {
  constructor(registry: WorkflowRegistry) {
    super(registry, "invoices");
  }

  @Saga("createInvoice")
  async run(input: InvoiceInput): Promise<InvoiceResult> {
    const reservation = await this.reserveQuota(input);
    const charge = await this.processCharge(input, reservation);
    return { invoiceId: charge.invoiceId };
  }

  @SagaStep()
  private async reserveQuota(input: InvoiceInput): Promise<Reservation> {
    return this.quotaService.reserve(input.items);
  }

  // Compensation: called if later step fails
  private async compensateReserveQuota(input: InvoiceInput): Promise<void> {
    await this.quotaService.release(input.items);
  }

  @SagaStep()
  private async processCharge(input: InvoiceInput, reservation: Reservation): Promise<Charge> {
    return this.chargeService.charge(input.chargeMethod, reservation.total);
  }

  private async compensateProcessCharge(
    input: InvoiceInput,
    reservation: Reservation,
  ): Promise<void> {
    await this.chargeService.refund(input.chargeMethod);
  }
}
```

## Type exports

```typescript
// Core types
import type {
  OperationError,
  OperationResult,
  RetryPolicy,
  WorkflowStatus,
  WorkflowResult,
  WorkflowHandle,
  WorkflowStartOptions,
  SagaStatus,
  SagaResult,
  StepResult,
  SagaStepConfig,
  SagaExecutorConfig,
  OnCompensationExhausted,
  WorkflowModuleConfig,
} from "@zaytra/workflow-runtime";

// Idempotency types
import type {
  IdempotencyContext,
  ClientIdempotencyContext,
  WorkflowIdempotencyContext,
  ContentIdempotencyContext,
} from "@zaytra/workflow-runtime";
```

## Related documentation

- [[specs/docs/packages/service-runtime/service-broker]] — Broker integration for workflows
- [[specs/docs/packages/service-runtime/base-classes]] — BrokerWorkflows, BrokerSaga base classes
