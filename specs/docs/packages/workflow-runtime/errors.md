---
tags:
  - dbos
  - error
  - retry
  - timeout
  - policy
related:
  - dbos/index
  - dbos/workflows
  - dbos/sagas
  - service-runtime/errors
---

# Error handling

Error classes, retry policies and timeout configuration.

## Overview

`@zaytra/workflow-runtime` classifies errors to determine retry behaviour:

| Error type         | Retryable | Use case                                  |
| ------------------ | --------- | ----------------------------------------- |
| `RetryableError`   | Yes       | Transient failures (network, rate limits) |
| `FatalError`       | No        | Business logic errors, validation         |
| `StepTimeoutError` | No        | Step execution timeout                    |

## Error classes

### RetryableError

Transient failures that should be retried:

```typescript
import { RetryableError } from "@zaytra/workflow-runtime";

@SagaStep({
  retry: { maxAttempts: 3, intervalSeconds: 2, backoffRate: 2 }
})
private async callExternalApi(): Promise<Response> {
  try {
    return await fetch(apiUrl);
  } catch (error) {
    if (error.code === "ECONNREFUSED" || error.code === "ETIMEDOUT") {
      throw new RetryableError("External API unavailable", error);
    }
    throw error;
  }
}
```

### FatalError

Business logic errors that are not retried:

```typescript
import { FatalError } from "@zaytra/workflow-runtime";

@SagaStep()
private async validateInvoice(input: InvoiceInput): Promise<void> {
  if (input.items.length === 0) {
    throw new FatalError("Invoice must have line items", undefined, "EMPTY_INVOICE");
  }

  const contact = await this.contacts.find(input.contactId);
  if (!contact) {
    throw new FatalError(
      "Contact not found",
      undefined,
      "CONTACT_NOT_FOUND"
    );
  }

  if (contact.status === "suspended") {
    throw new FatalError(
      "Contact account suspended",
      undefined,
      "CONTACT_SUSPENDED"
    );
  }
}
```

### StepTimeoutError

Thrown automatically when a step exceeds its timeout:

```typescript
@WorkflowStep({ timeoutMs: 30_000 })
private async longOperation(): Promise<void> {
  // If this takes > 30 seconds, StepTimeoutError is thrown
  await this.slowService.process();
}

// StepTimeoutError extends FatalError (non-retryable)
```

## Error classification

The `isRetryableError()` function classifies errors:

### Retryable (transient)

Errors classified as retryable:

```typescript
// Network errors
"ECONNREFUSED";
"ECONNRESET";
"ETIMEDOUT";
"ENOTFOUND";
"EPIPE";

// HTTP status codes
502; // Bad Gateway
503; // Service Unavailable
504; // Gateway Timeout

// Explicit retryable
error.retryable === true;
error instanceof RetryableError;
```

### Non-retryable (fatal)

Errors classified as fatal:

```typescript
// Explicit non-retryable
error.retryable === false;
error instanceof FatalError;
error instanceof StepTimeoutError;

// Validation errors
error instanceof ValidationError;

// Business logic errors
("INSUFFICIENT_QUOTA");
("CHARGE_DECLINED");
("CONTACT_SUSPENDED");
```

### Classification example

```typescript
import { isRetryableError, RetryableError, FatalError } from "@zaytra/workflow-runtime";

@SagaStep()
private async processCharge(input: ChargeInput): Promise<Charge> {
  try {
    return await this.chargeGateway.charge(input);
  } catch (error) {
    if (error.code === "CARD_DECLINED") {
      // Business logic error - don't retry
      throw new FatalError("Charge declined", error, "CHARGE_DECLINED");
    }

    if (error.code === "GATEWAY_TIMEOUT") {
      // Transient error - retry
      throw new RetryableError("Charge gateway timeout", error);
    }

    // Let DBOS classify based on error properties
    throw error;
  }
}
```

## OperationError format

Standardized error format for workflow results:

```typescript
interface OperationError {
  message: string; // Human-readable message
  code?: string; // Error code (e.g., "INSUFFICIENT_QUOTA")
  retryable: boolean; // Whether error was retryable
  name?: string; // Error class name
  stack?: string; // Stack trace (development only)
}
```

### In SagaResult

```typescript
const result = await registry.run<InvoiceInput, SagaResult<InvoiceResult>>(
  "invoices.createInvoice",
  input,
  ctx,
);

if (!result.success && result.error) {
  console.log(result.error.code); // "INSUFFICIENT_QUOTA"
  console.log(result.error.message); // "Not enough quota"
  console.log(result.error.retryable); // false
}
```

## Retry policies

### RetryPolicy type

```typescript
interface RetryPolicy {
  maxAttempts: number; // Total attempts (1 = no retry)
  intervalSeconds: number; // Initial interval between retries
  backoffRate: number; // Multiplier for exponential backoff
}
```

### Delay calculation

For `{ maxAttempts: 5, intervalSeconds: 2, backoffRate: 2 }`:

| Attempt | Delay          |
| ------- | -------------- |
| 1       | 0s (immediate) |
| 2       | 2s             |
| 3       | 4s             |
| 4       | 8s             |
| 5       | 16s            |

Formula: `delay = intervalSeconds * (backoffRate ^ (attempt - 2))`

### Default policies

```typescript
// Default for steps (no retry)
const DEFAULT_RETRY_POLICY: RetryPolicy = {
  maxAttempts: 1,
  intervalSeconds: 0,
  backoffRate: 1,
};

// Default for compensation (aggressive retry)
const DEFAULT_COMPENSATION_RETRY: RetryPolicy = {
  maxAttempts: 10,
  intervalSeconds: 1,
  backoffRate: 2,
};
// Delays: 1s, 2s, 4s, 8s, 16s, 32s, 64s, 128s, 256s, 512s
```

### Configuring retries

```typescript
// Step-level retry
@SagaStep({
  retry: {
    maxAttempts: 5,
    intervalSeconds: 2,
    backoffRate: 2,
  }
})
private async callExternalService(): Promise<Response> { ... }

// Saga-level compensation retry
@Saga("createInvoice", {
  compensationRetryPolicy: {
    maxAttempts: 20,
    intervalSeconds: 5,
    backoffRate: 1.5,
  }
})
async run(input: InvoiceInput): Promise<InvoiceResult> { ... }
```

## Timeouts

### Default timeout

```typescript
const DEFAULT_STEP_TIMEOUT_MS = 30_000; // 30 seconds
```

### Configuring the timeout

```typescript
@WorkflowStep({ timeoutMs: 60_000 })  // 60 seconds
private async longRunningOperation(): Promise<void> {
  // ...
}

@SagaStep({ timeoutMs: 120_000 })  // 2 minutes
private async processLargeFile(): Promise<void> {
  // ...
}
```

### Abort signal

Steps receive an `AbortSignal` that fires on timeout:

```typescript
import { getSignal } from "@zaytra/workflow-runtime";

@WorkflowStep({ timeoutMs: 30_000 })
private async fetchData(): Promise<Data> {
  const signal = getSignal();

  // Pass to fetch
  const response = await fetch(url, { signal });

  // Or check manually
  if (signal.aborted) {
    throw new Error("Operation aborted");
  }

  return response.json();
}
```

### Timeout behaviour

```
┌─────────────────────────────────────────────────────────────┐
│  Step: fetchData (timeoutMs: 30000)                         │
├─────────────────────────────────────────────────────────────┤
│                                                              │
│  t=0s     Start step execution                               │
│  t=29s    Still running...                                   │
│  t=30s    TIMEOUT! AbortSignal fires                         │
│           ↓                                                  │
│  t=30s    StepTimeoutError thrown                            │
│           ↓                                                  │
│  t=30s    Step marked as FAILED (non-retryable)             │
│           ↓                                                  │
│  t=30s    Saga begins compensation                           │
│                                                              │
└─────────────────────────────────────────────────────────────┘
```

## Error handling patterns

### Wrapping external calls

```typescript
@SagaStep()
private async callQuotaService(items: Item[]): Promise<Reservation> {
  try {
    return await this.quotaService.reserve(items);
  } catch (error) {
    // Classify errors
    if (error.code === "INSUFFICIENT_QUOTA") {
      throw new FatalError("Insufficient quota", error, "INSUFFICIENT_QUOTA");
    }
    if (error.code === "SERVICE_UNAVAILABLE") {
      throw new RetryableError("Quota service down", error);
    }
    // Let DBOS handle unknown errors
    throw error;
  }
}
```

### Timeout-aware operations

```typescript
@WorkflowStep({ timeoutMs: 60_000 })
private async processBatch(items: Item[]): Promise<void> {
  const signal = getSignal();

  for (const item of items) {
    if (signal.aborted) {
      throw new FatalError("Processing interrupted by timeout");
    }
    await this.processItem(item);
  }
}
```

### Handling compensation errors

```typescript
@Saga("createInvoice", {
  onCompensationExhausted: async (step, method, error, ctx) => {
    // All retry attempts failed
    await this.dlq.send({
      type: "COMPENSATION_FAILED",
      sagaId: ctx.sagaId,
      step,
      method,
      error: error.message,
      timestamp: new Date().toISOString(),
    });

    await this.alerting.critical({
      message: `Manual intervention required: ${step}`,
      sagaId: ctx.sagaId,
      error: error.message,
    });
  },
})
async run(input: InvoiceInput): Promise<InvoiceResult> { ... }
```

## Complete example

```typescript
import {
  BaseSaga,
  Saga,
  SagaStep,
  RetryableError,
  FatalError,
  getSignal,
} from "@zaytra/workflow-runtime";

@Injectable()
class ChargeSaga extends BaseSaga<ChargeInput, ChargeResult> {
  @Saga("processCharge", {
    compensationRetryPolicy: {
      maxAttempts: 10,
      intervalSeconds: 2,
      backoffRate: 2,
    },
    onCompensationExhausted: async (step, method, error, ctx) => {
      await this.alertService.critical({
        type: "COMPENSATION_FAILED",
        sagaId: ctx.sagaId,
        step,
        error: error.message,
      });
    },
  })
  async run(input: ChargeInput): Promise<ChargeResult> {
    const validation = await this.validateCharge(input);
    const charge = await this.chargeCard(input, validation);
    await this.sendReceipt(input, charge);
    return { transactionId: charge.id };
  }

  @SagaStep()
  private async validateCharge(input: ChargeInput): Promise<Validation> {
    const card = await this.cardService.validate(input.cardToken);

    if (!card.valid) {
      throw new FatalError("Invalid card", undefined, "INVALID_CARD");
    }

    if (card.expired) {
      throw new FatalError("Card expired", undefined, "CARD_EXPIRED");
    }

    return { card };
  }

  @SagaStep({
    timeoutMs: 60_000,
    retry: { maxAttempts: 3, intervalSeconds: 5, backoffRate: 2 },
  })
  private async chargeCard(input: ChargeInput, validation: Validation): Promise<Charge> {
    const signal = getSignal();

    try {
      return await this.chargeGateway.charge({
        amount: input.amount,
        card: validation.card,
        signal,
      });
    } catch (error) {
      if (error.code === "DECLINED") {
        throw new FatalError("Card declined", error, "CARD_DECLINED");
      }
      if (error.code === "FRAUD_DETECTED") {
        throw new FatalError("Fraud detected", error, "FRAUD_DETECTED");
      }
      if (error.code === "GATEWAY_ERROR") {
        throw new RetryableError("Gateway error", error);
      }
      throw error;
    }
  }

  private async compensateChargeCard(input: ChargeInput, validation: Validation): Promise<void> {
    await this.chargeGateway.refund({
      amount: input.amount,
      card: validation.card,
    });
  }

  @SagaStep({ retriesAllowed: false })
  private async sendReceipt(input: ChargeInput, charge: Charge): Promise<void> {
    await this.emailService.send({
      to: input.email,
      template: "charge-receipt",
      data: { amount: input.amount, transactionId: charge.id },
    });
  }
}
```

## Related documentation

- [[specs/docs/packages/workflow-runtime/index]] — Package overview
- [[specs/docs/packages/workflow-runtime/workflows]] — Workflow step configuration
- [[specs/docs/packages/workflow-runtime/sagas]] — Saga compensation
- [[specs/docs/packages/service-runtime/errors]] — Shared Kernel error classes
