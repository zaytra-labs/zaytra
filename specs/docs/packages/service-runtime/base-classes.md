---
tags:
  - service-runtime
  - base-class
  - action
  - event
  - workflow
  - saga
related:
  - service-runtime/index
  - service-runtime/service-broker
  - service-runtime/decorators
  - dbos
---

# Base classes

Base classes for actions, event handlers, workflows and sagas with automatic registration in the
broker.

## Overview

| Base Class        | Purpose                             | Decorator                    |
| ----------------- | ----------------------------------- | ---------------------------- |
| `BrokerActions`   | Action handlers                     | `@Action`                    |
| `EventHandlers`   | Event handlers                      | `@EventHandler`              |
| `BrokerWorkflows` | Durable workflows with compensation | `@Workflow`, `@WorkflowStep` |
| `BrokerSaga`      | Compensating transactions           | `@Saga`, `@SagaStep`         |

All base classes:

- Require a `ServiceBroker` instance via `@InjectBroker`
- Automatically register decorated methods on initialization
- Provide access to the broker for inter-service communication

## BrokerActions

Base class for action handlers with automatic registration.

### Basic Usage

```typescript
import { Injectable } from "@nestjs/common";
import { BrokerActions, Action, InjectBroker, ServiceBroker } from "@zaytra/service-runtime";

@Injectable()
class QuotaActions extends BrokerActions {
  constructor(
    @InjectBroker("quota") broker: ServiceBroker,
    private readonly quotaService: QuotaService,
    private readonly reservationService: ReservationService,
  ) {
    super(broker);
  }

  @Action("getQuota")
  async getQuota(params: { documentId: string }): Promise<QuotaLevel> {
    return this.quotaService.getLevel(params.documentId);
  }

  @Action("reserveQuota")
  async reserveQuota(params: ReserveQuotaInput): Promise<Reservation> {
    return this.reservationService.create(params);
  }

  @Action("releaseQuota")
  async releaseQuota(params: { reservationId: string }): Promise<void> {
    await this.reservationService.release(params.reservationId);
  }
}
```

### With Validation and Authorization

```typescript
import {
  BrokerActions,
  Action,
  ZodSchema,
  Policy,
  InjectBroker,
  type Authorizable,
} from "@zaytra/service-runtime";

@Injectable()
class DocumentActions extends BrokerActions implements Authorizable {
  readonly authProvider: AuthProvider;

  constructor(
    @InjectBroker("documents") broker: ServiceBroker,
    @Inject(AUTH_PROVIDER) authProvider: AuthProvider,
    private readonly documentService: DocumentService,
  ) {
    super(broker);
    this.authProvider = authProvider;
  }

  @Action("getDocument")
  async getDocument(params: { id: string }): Promise<Document | null> {
    return this.documentService.findById(params.id);
  }

  @Action("createDocument")
  @ZodSchema(createDocumentSchema)
  @Policy<CreateDocumentInput>({
    resource: "document",
    action: "create",
    organizationId: (_, params) => params.organizationId,
  })
  async createDocument(params: CreateDocumentInput): Promise<Document> {
    return this.documentService.create(params);
  }

  @Action("deleteDocument")
  @Policy<DeleteDocumentInput>({
    resource: "document",
    action: "delete",
    organizationId: (_, params) => params.organizationId,
  })
  async deleteDocument(params: DeleteDocumentInput): Promise<void> {
    await this.documentService.delete(params.id);
  }
}
```

### Calling Other Services

```typescript
@Injectable()
class InvoiceActions extends BrokerActions {
  @Action("createInvoice")
  async createInvoice(params: CreateInvoiceInput): Promise<Invoice> {
    // Call quota service
    const reservation = await this.broker.call<Reservation>("quota.reserveQuota", {
      items: params.items,
    });

    // Call billing service
    const totals = await this.broker.call<InvoiceTotals>("billing.calculateTotals", {
      items: params.items,
      currency: params.currency,
    });

    return this.invoiceService.create({
      ...params,
      reservationId: reservation.id,
      total: totals.total,
    });
  }
}
```

## EventHandlers

Base class for event handlers with automatic registration.

### Basic Usage

```typescript
import { Injectable } from "@nestjs/common";
import { EventHandlers, EventHandler, InjectBroker, ServiceBroker } from "@zaytra/service-runtime";

@Injectable()
class QuotaEventHandlers extends EventHandlers {
  constructor(
    @InjectBroker("quota") broker: ServiceBroker,
    private readonly quotaService: QuotaService,
    private readonly notificationService: NotificationService,
  ) {
    super(broker);
  }

  @EventHandler("invoice.created")
  async onInvoiceCreated(event: InvoiceCreatedEvent): Promise<void> {
    await this.quotaService.reserveForInvoice(event.invoiceId, event.items);
  }

  @EventHandler("invoice.cancelled")
  async onInvoiceCancelled(event: InvoiceCancelledEvent): Promise<void> {
    await this.quotaService.releaseForInvoice(event.invoiceId);
  }

  @EventHandler("quota.low", {
    retryPolicy: { maxAttempts: 3, intervalSeconds: 10, backoffRate: 2 },
  })
  async onQuotaLow(event: QuotaLowEvent): Promise<void> {
    await this.notificationService.sendLowQuotaAlert(event.documentId, event.available);
  }
}
```

### Multiple Event Handlers

```typescript
@Injectable()
class SearchEventHandlers extends EventHandlers {
  constructor(
    @InjectBroker("search") broker: ServiceBroker,
    private readonly searchIndexService: SearchIndexService,
  ) {
    super(broker);
  }

  @EventHandler("document.created")
  async onDocumentCreated(event: DocumentCreatedEvent): Promise<void> {
    await this.searchIndexService.indexDocument(event.document);
  }

  @EventHandler("document.updated")
  async onDocumentUpdated(event: DocumentUpdatedEvent): Promise<void> {
    await this.searchIndexService.updateDocument(event.document);
  }

  @EventHandler("document.deleted")
  async onDocumentDeleted(event: DocumentDeletedEvent): Promise<void> {
    await this.searchIndexService.removeDocument(event.documentId);
  }
}
```

## BrokerWorkflows

Base class for durable workflows with broker integration.

### Basic Usage

```typescript
import { Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  Workflow,
  WorkflowStep,
  InjectBroker,
  ServiceBroker,
} from "@zaytra/service-runtime";

@Injectable()
class FileCleanupWorkflow extends BrokerWorkflows<string, CleanupResult> {
  constructor(@InjectBroker("media") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("fileCleanup")
  async run(fileId: string): Promise<CleanupResult> {
    await this.deleteFile(fileId);
    await this.cleanupThumbnails(fileId);
    await this.notifyCleanup(fileId);
    return { cleaned: true, fileId };
  }

  @WorkflowStep()
  private async deleteFile(fileId: string): Promise<void> {
    await this.broker.call("storage.deleteFile", { fileId });
  }

  @WorkflowStep()
  private async cleanupThumbnails(fileId: string): Promise<void> {
    await this.broker.call("storage.deleteThumbnails", { fileId });
  }

  @WorkflowStep({ retriesAllowed: false })
  private async notifyCleanup(fileId: string): Promise<void> {
    await this.broker.call("notifications.send", {
      type: "file_cleaned",
      fileId,
    });
  }
}
```

### Complex Workflow

```typescript
@Injectable()
class InvoiceProcessingWorkflow extends BrokerWorkflows<InvoiceInput, ProcessingResult> {
  constructor(@InjectBroker("invoices") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("invoiceProcessing")
  async run(input: InvoiceInput): Promise<ProcessingResult> {
    // Step 1: Validate invoice
    const validation = await this.validateInvoice(input);
    if (!validation.valid) {
      return { status: "rejected", reason: validation.errors };
    }

    // Step 2: Reserve quota
    const reservation = await this.reserveQuota(input);

    // Step 3: Process charge
    const charge = await this.processCharge(input, reservation);

    // Step 4: Issue receipt
    const receipt = await this.issueReceipt(input, charge);

    // Step 5: Update invoice status
    await this.updateInvoiceStatus(input.invoiceId, "processed");

    return {
      status: "processed",
      invoiceId: input.invoiceId,
      receiptNumber: receipt.number,
    };
  }

  @WorkflowStep()
  private async validateInvoice(input: InvoiceInput): Promise<ValidationResult> {
    return this.broker.call("invoices.validate", input);
  }

  @WorkflowStep()
  private async reserveQuota(input: InvoiceInput): Promise<Reservation> {
    return this.broker.call("quota.reserve", { items: input.items });
  }

  @WorkflowStep()
  private async processCharge(input: InvoiceInput, reservation: Reservation): Promise<Charge> {
    return this.broker.call("charges.charge", {
      invoiceId: input.invoiceId,
      amount: reservation.total,
      method: input.chargeMethod,
    });
  }

  @WorkflowStep({ retriesAllowed: false })
  private async issueReceipt(input: InvoiceInput, charge: Charge): Promise<Receipt> {
    return this.broker.call("receipts.issue", {
      invoiceId: input.invoiceId,
      address: input.billingAddress,
    });
  }

  @WorkflowStep()
  private async updateInvoiceStatus(invoiceId: string, status: string): Promise<void> {
    await this.broker.call("invoices.updateStatus", { invoiceId, status });
  }
}
```

### Workflow Execution

```typescript
// Via broker
const result = await broker.runWorkflow<ProcessingResult>(
  "invoices.invoiceProcessing",
  invoiceInput,
  {
    source: "content",
    resourceId: invoiceInput.invoiceId,
    operation: "process",
  },
);

// Check status
const registry = broker.getWorkflowRegistry();
const handle = await registry.getWorkflowHandle(workflowId);
const status = await handle.getStatus();
```

## BrokerSaga

Base class for sagas with automatic compensation on failure.

### Basic Usage

```typescript
import { Injectable } from "@nestjs/common";
import {
  BrokerSaga,
  Saga,
  SagaStep,
  InjectBroker,
  ServiceBroker,
  type SagaResult,
} from "@zaytra/service-runtime";

@Injectable()
class InvoiceSaga extends BrokerSaga<InvoiceInput, InvoiceResult> {
  constructor(@InjectBroker("invoices") broker: ServiceBroker) {
    super(broker);
  }

  @Saga("createInvoice")
  async run(input: InvoiceInput): Promise<SagaResult<InvoiceResult>> {
    // Step 1: Reserve quota
    const reservation = await this.reserveQuota(input);

    // Step 2: Process charge
    const charge = await this.processCharge(input, reservation);

    // Step 3: Create invoice
    const invoice = await this.createInvoice(input, reservation, charge);

    return { invoiceId: invoice.id, status: "completed" };
  }

  // Forward step
  @SagaStep()
  private async reserveQuota(input: InvoiceInput): Promise<Reservation> {
    return this.broker.call("quota.reserve", { items: input.items });
  }

  // Compensation for reserveQuota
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

  // Compensation for processCharge
  private async compensateProcessCharge(
    input: InvoiceInput,
    reservation: Reservation,
  ): Promise<void> {
    await this.broker.call("charges.refund", {
      amount: reservation.total,
      method: input.chargeMethod,
    });
  }

  @SagaStep()
  private async createInvoice(
    input: InvoiceInput,
    reservation: Reservation,
    charge: Charge,
  ): Promise<Invoice> {
    return this.broker.call("invoices.create", {
      ...input,
      reservationId: reservation.id,
      chargeId: charge.id,
    });
  }

  // Compensation for createInvoice
  private async compensateCreateInvoice(
    input: InvoiceInput,
    reservation: Reservation,
    charge: Charge,
  ): Promise<void> {
    await this.broker.call("invoices.cancel", { invoiceId: input.invoiceId });
  }
}
```

### Compensation Behavior

```
Invoice creation saga
─────────────────────
1. reserveQuota() ──────────► SUCCESS
2. processCharge()   ──────────► SUCCESS
3. createInvoice()      ──────────► FAILURE

Automatic compensation (in reverse order):
──────────────────────────────────────
3. compensateProcessCharge() ──► Refund
2. compensateReserveQuota() ─► Release quota
1. (reserveQuota has no prior steps)
```

### Saga Execution

```typescript
// Via broker
const result = await broker.runSaga<InvoiceResult>("invoices.createInvoice", invoiceInput, {
  source: "content",
  resourceId: invoiceInput.invoiceId,
  operation: "createInvoice",
});

// Check result
if (result.status === "completed") {
  console.log("Invoice created:", result.data.invoiceId);
} else if (result.status === "compensated") {
  console.log("Saga rolled back");
  console.log("Compensation errors:", result.compensationErrors);
} else if (result.status === "failed") {
  console.log("Saga failed:", result.error);
}
```

### SagaResult Type

```typescript
type SagaResult<T> =
  | { status: "completed"; data: T }
  | { status: "compensated"; compensationErrors?: Error[] }
  | { status: "failed"; error: Error };
```

## Module Registration

All base class implementations must be registered in the module providers:

```typescript
// quota.module.ts
import { Module } from "@nestjs/common";
import { BrokerModule } from "@zaytra/service-runtime";

@Module({
  imports: [BrokerModule.forFeature({ serviceName: "quota" })],
  providers: [
    // Actions
    QuotaActions,

    // Event handlers
    QuotaEventHandlers,

    // Workflows
    QuotaReservationWorkflow,

    // Sagas
    QuotaAdjustmentSaga,

    // Services and repositories
    QuotaService,
    QuotaRepository,
  ],
})
export class QuotaModule {}
```

## Related documentation

- [[specs/docs/packages/service-runtime/service-broker]] — ServiceBroker API reference
- [[specs/docs/packages/service-runtime/decorators]] — @Action, @EventHandler, @Workflow decorators
- [[specs/docs/packages/workflow-runtime/index|DBOS]] — DBOS workflow engine details
