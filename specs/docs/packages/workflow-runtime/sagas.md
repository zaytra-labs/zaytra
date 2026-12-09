---
tags:
  - dbos
  - saga
  - compensation
  - distributed-transaction
  - rollback
related:
  - dbos/index
  - dbos/workflows
  - dbos/registry
  - dbos/errors
---

# Sagas

Durable workflows with automatic compensation on failure.

## Overview

A saga is a workflow that automatically compensates already completed steps if a subsequent step
fails. Each step can define a compensation method that undoes its effects.

## BaseSaga

Abstract base workflow class with automatic compensation:

```typescript
import { BaseSaga, Saga, SagaStep, WorkflowRegistry } from "@zaytra/workflow-runtime";

@Injectable()
class InvoiceSaga extends BaseSaga<InvoiceInput, InvoiceResult> {
  constructor(
    registry: WorkflowRegistry,
    private readonly quota: QuotaService,
    private readonly charges: ChargeService,
  ) {
    super(registry, "invoices");
  }

  @Saga("createInvoice")
  async run(input: InvoiceInput): Promise<SagaResult<InvoiceResult>> {
    const reservation = await this.reserveQuota(input);
    const charge = await this.processCharge(input, reservation);
    return { invoiceId: charge.invoiceId };
  }

  // ========== Step 1: Reserve Quota ==========

  @SagaStep()
  private async reserveQuota(input: InvoiceInput): Promise<Reservation> {
    return this.quota.reserve(input.items);
  }

  // Compensation: called if later step fails
  private async compensateReserveQuota(input: InvoiceInput): Promise<void> {
    await this.quota.release(input.items);
  }

  // ========== Step 2: Process Charge ==========

  @SagaStep({ timeoutMs: 60_000 })
  private async processCharge(input: InvoiceInput, reservation: Reservation): Promise<Charge> {
    return this.charges.charge(input.chargeMethod, reservation.total);
  }

  private async compensateProcessCharge(
    input: InvoiceInput,
    reservation: Reservation,
  ): Promise<void> {
    await this.charges.refund(input.chargeMethod);
  }
}
```

## @Saga Decorator

Marks the `run()` method as the saga entrypoint:

```typescript
@Saga(name: string, config?: SagaConfig)
```

### Parameters

```typescript
interface SagaConfig {
  // Retry policy for compensation methods
  compensationRetryPolicy?: RetryPolicy;

  // Callback when compensation exhausts retries
  onCompensationExhausted?: OnCompensationExhausted;
}

type OnCompensationExhausted = (
  step: string,
  method: string,
  error: Error,
  context: { sagaId: string },
) => void | Promise<void>;
```

### Default Compensation Retry

```typescript
const DEFAULT_COMPENSATION_RETRY: RetryPolicy = {
  maxAttempts: 10,
  intervalSeconds: 1,
  backoffRate: 2, // 1s, 2s, 4s, 8s, 16s, 32s, 64s, 128s, 256s, 512s
};
```

### Dead Letter Queue Hook

```typescript
@Saga("createInvoice", {
  onCompensationExhausted: async (step, method, error, ctx) => {
    await dlq.send({
      type: "COMPENSATION_FAILED",
      sagaId: ctx.sagaId,
      step,
      method,
      error: error.message,
      timestamp: new Date().toISOString(),
    });

    await alerting.critical({
      message: `Saga compensation failed: ${step}`,
      sagaId: ctx.sagaId,
    });
  },
})
async run(input: InvoiceInput): Promise<InvoiceResult> { ... }
```

## @SagaStep Decorator

Marks a method as a saga step that has compensation:

```typescript
@SagaStep(config?: SagaStepConfig)
```

### Parameters

```typescript
interface SagaStepConfig {
  name?: string; // Step name for logging
  timeoutMs?: number; // Execution timeout (default: 30000)
  retry?: RetryPolicy; // Retry configuration for the step
  retriesAllowed?: boolean; // Enable/disable retries (default: true)
}
```

## Compensation Convention

Compensation methods follow the naming convention: `compensate${PascalCase(stepMethodName)}`.

| Step Method     | Compensation Method       |
| --------------- | ------------------------- |
| `reserveQuota`  | `compensateReserveQuota`  |
| `processCharge` | `compensateProcessCharge` |
| `createUser`    | `compensateCreateUser`    |
| `sendEmail`     | `compensateSendEmail`     |

### Method Signature

Compensation receives the same arguments as the main step:

```typescript
@SagaStep()
private async processCharge(
  input: InvoiceInput,
  reservation: Reservation
): Promise<Charge> {
  return this.charges.charge(...);
}

// Same arguments
private async compensateProcessCharge(
  input: InvoiceInput,
  reservation: Reservation
): Promise<void> {
  await this.charges.refund(...);
}
```

### Steps Without Compensation

Steps without a compensation method are considered non-critical:

```typescript
@SagaStep({ retriesAllowed: false })
private async sendConfirmationEmail(invoiceId: string): Promise<void> {
  // No compensateSendConfirmationEmail method
  // Failure here triggers compensation of prior steps
  // But this step itself has no undo action
  await this.email.send(invoiceId);
}
```

## Compensation flow

```
┌─────────────────────────────────────────────────────────────────┐
│  Saga: createInvoice                                               │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  1. reserveQuota() ───────────────────────► ✅ Success       │
│     └── result: { reservationId: "res_123", total: 100 }        │
│                                                                  │
│  2. processCharge() ─────────────────────────► ✅ Success       │
│     └── result: { chargeId: "pay_456", status: "charged" }     │
│                                                                  │
│  3. issueReceipt() ─────────────────────────► ❌ FAIL          │
│     └── error: ReceiptServiceUnavailable                       │
│                                                                  │
│  ═══════════════════ COMPENSATION (reverse order) ══════════════│
│                                                                  │
│  ← compensateProcessCharge() ────────────────► ✅ Refunded      │
│                                                                  │
│  ← compensateReserveQuota() ──────────────► ✅ Released      │
│                                                                  │
│  Result: {                                                       │
│    success: false,                                               │
│    status: "compensated",                                        │
│    compensated: true,                                            │
│    failedStep: "issueReceipt"                                  │
│  }                                                               │
└─────────────────────────────────────────────────────────────────┘
```

## SagaResult

Saga execution result type:

```typescript
interface SagaResult<TOutput> {
  success: boolean; // Whether saga completed successfully
  status: SagaStatus; // Current status
  data?: TOutput; // Result data (if success)
  error?: OperationError; // Error details (if failed)
  failedStep?: string; // Step that caused failure
  compensated: boolean; // Whether all compensations succeeded
}

type SagaStatus =
  | "pending" // Not yet started
  | "running" // Currently executing
  | "completed" // All steps succeeded
  | "compensating" // Running compensation
  | "compensated" // Failed but compensations succeeded
  | "failed"; // Failed and some compensations failed
```

### Checking the result

```typescript
const result = await registry.run<InvoiceInput, SagaResult<InvoiceResult>>(
  "invoices.createInvoice",
  invoiceInput,
  idempotencyContext,
);

if (result.success) {
  console.log("Invoice created:", result.data.invoiceId);
} else if (result.status === "compensated") {
  console.log("Invoice failed, all changes rolled back");
  console.log("Failed step:", result.failedStep);
} else if (result.status === "failed") {
  console.log("Invoice failed, SOME COMPENSATIONS FAILED");
  console.log("Manual intervention required");
}
```

## Saga context

Accessing the saga context inside steps:

```typescript
import { getSagaContext } from "@zaytra/workflow-runtime";

@SagaStep()
private async processCharge(input: InvoiceInput): Promise<Charge> {
  const ctx = getSagaContext();

  console.log("Saga ID:", ctx.sagaId);

  return this.charges.charge({
    ...input,
    idempotencyKey: ctx.sagaId,  // Use saga ID for charge idempotency
  });
}
```

## Complete example

```typescript
import {
  BaseSaga,
  Saga,
  SagaStep,
  WorkflowRegistry,
  RetryableError,
  FatalError,
  getSagaContext,
} from "@zaytra/workflow-runtime";
import { Injectable } from "@nestjs/common";

interface InvoiceInput {
  contactId: string;
  items: Array<{ documentId: string; quantity: number }>;
  chargeMethod: string;
  billingAddress: Address;
}

interface InvoiceResult {
  invoiceId: string;
  total: number;
}

@Injectable()
export class InvoiceSaga extends BaseSaga<InvoiceInput, InvoiceResult> {
  constructor(
    registry: WorkflowRegistry,
    private readonly quota: QuotaService,
    private readonly charges: ChargeService,
    private readonly invoices: InvoiceService,
    private readonly receipts: ReceiptService,
    private readonly notifications: NotificationService,
  ) {
    super(registry, "invoices");
  }

  @Saga("createInvoice", {
    onCompensationExhausted: async (step, method, error, ctx) => {
      await this.dlq.send({
        type: "COMPENSATION_FAILED",
        sagaId: ctx.sagaId,
        step,
        error: error.message,
      });
    },
  })
  async run(input: InvoiceInput): Promise<InvoiceResult> {
    // Step 1: Validate (no compensation needed)
    await this.validateInvoice(input);

    // Step 2: Reserve quota
    const reservation = await this.reserveQuota(input);

    // Step 3: Create invoice record
    const invoiceId = await this.createInvoiceRecord(input, reservation);

    // Step 4: Process charge
    const charge = await this.processCharge(input, reservation, invoiceId);

    // Step 5: Issue receipt
    await this.issueReceipt(input, invoiceId);

    // Step 6: Send confirmation (non-critical)
    await this.sendConfirmation(input, invoiceId);

    return { invoiceId, total: charge.amount };
  }

  // ========== Step 1: Validate ==========

  @SagaStep()
  private async validateInvoice(input: InvoiceInput): Promise<void> {
    if (input.items.length === 0) {
      throw new FatalError("Invoice must have line items", undefined, "EMPTY_INVOICE");
    }

    for (const item of input.items) {
      const exists = await this.quota.documentExists(item.documentId);
      if (!exists) {
        throw new FatalError(
          `Document not found: ${item.documentId}`,
          undefined,
          "DOCUMENT_NOT_FOUND",
        );
      }
    }
  }
  // No compensation - validation has no side effects

  // ========== Step 2: Reserve Quota ==========

  @SagaStep({
    retry: { maxAttempts: 3, intervalSeconds: 2, backoffRate: 2 },
  })
  private async reserveQuota(input: InvoiceInput): Promise<Reservation> {
    try {
      return await this.quota.reserve(input.items);
    } catch (error) {
      if (error.code === "INSUFFICIENT_QUOTA") {
        throw new FatalError("Insufficient quota", error, "INSUFFICIENT_QUOTA");
      }
      throw new RetryableError("Quota service unavailable", error);
    }
  }

  private async compensateReserveQuota(input: InvoiceInput): Promise<void> {
    await this.quota.release(input.items);
  }

  // ========== Step 3: Create Invoice Record ==========

  @SagaStep()
  private async createInvoiceRecord(
    input: InvoiceInput,
    reservation: Reservation,
  ): Promise<string> {
    return this.invoices.create({
      contactId: input.contactId,
      items: input.items,
      total: reservation.total,
      status: "pending",
    });
  }

  private async compensateCreateInvoiceRecord(
    input: InvoiceInput,
    reservation: Reservation,
  ): Promise<void> {
    const invoiceId = await this.invoices.findPendingInvoice(input.contactId, input.items);
    if (invoiceId) {
      await this.invoices.cancel(invoiceId, "Saga compensation");
    }
  }

  // ========== Step 4: Process Charge ==========

  @SagaStep({ timeoutMs: 60_000 })
  private async processCharge(
    input: InvoiceInput,
    reservation: Reservation,
    invoiceId: string,
  ): Promise<Charge> {
    const ctx = getSagaContext();

    return this.charges.charge({
      contactId: input.contactId,
      amount: reservation.total,
      method: input.chargeMethod,
      invoiceId,
      idempotencyKey: `${ctx.sagaId}-charge`,
    });
  }

  private async compensateProcessCharge(
    input: InvoiceInput,
    reservation: Reservation,
    invoiceId: string,
  ): Promise<void> {
    await this.charges.refund({
      contactId: input.contactId,
      amount: reservation.total,
      method: input.chargeMethod,
      invoiceId,
      reason: "Invoice cancelled",
    });
  }

  // ========== Step 5: Issue Receipt ==========

  @SagaStep()
  private async issueReceipt(input: InvoiceInput, invoiceId: string): Promise<void> {
    await this.receipts.issue({
      invoiceId,
      address: input.billingAddress,
    });
  }

  private async compensateIssueReceipt(input: InvoiceInput, invoiceId: string): Promise<void> {
    await this.receipts.void(invoiceId);
  }

  // ========== Step 6: Send Confirmation (non-critical) ==========

  @SagaStep({ retriesAllowed: false })
  private async sendConfirmation(input: InvoiceInput, invoiceId: string): Promise<void> {
    await this.notifications.sendInvoiceConfirmation(input.contactId, invoiceId);
  }
  // No compensation - notification doesn't need to be "unsent"
}
```

## Broker Integration

Use `BrokerSaga` from `@zaytra/service-runtime` for broker integration:

```typescript
import { BrokerSaga, Saga, SagaStep, InjectBroker } from "@zaytra/service-runtime";

@Injectable()
class InvoiceSaga extends BrokerSaga<InvoiceInput, InvoiceResult> {
  constructor(@InjectBroker("invoices") broker: ServiceBroker) {
    super(broker);
  }

  @Saga("createInvoice")
  async run(input: InvoiceInput): Promise<SagaResult<InvoiceResult>> {
    const reservation = await this.reserveQuota(input);
    const charge = await this.processCharge(input, reservation);
    return { invoiceId: charge.invoiceId };
  }

  @SagaStep()
  private async reserveQuota(input: InvoiceInput): Promise<Reservation> {
    return this.broker.call("quota.reserve", { items: input.items });
  }

  private async compensateReserveQuota(input: InvoiceInput): Promise<void> {
    await this.broker.call("quota.release", { items: input.items });
  }

  @SagaStep()
  private async processCharge(input: InvoiceInput, reservation: Reservation): Promise<Charge> {
    return this.broker.call("charges.charge", {
      amount: reservation.total,
      method: input.chargeMethod,
    });
  }

  private async compensateProcessCharge(
    input: InvoiceInput,
    reservation: Reservation,
  ): Promise<void> {
    await this.broker.call("charges.refund", {
      amount: reservation.total,
      method: input.chargeMethod,
    });
  }
}
```

## Related documentation

- [[specs/docs/packages/workflow-runtime/index]] — Package overview
- [[specs/docs/packages/workflow-runtime/workflows]] — Simple durable workflows
- [[specs/docs/packages/workflow-runtime/registry]] — Starting and monitoring sagas
- [[specs/docs/packages/workflow-runtime/errors]] — Error handling and classification
- [[specs/docs/packages/service-runtime/base-classes]] — BrokerSaga integration
