---
tags:
  - service-runtime
  - decorator
  - action
  - validation
  - authorization
  - event
related:
  - service-runtime/index
  - service-runtime/base-classes
  - service-runtime/service-broker
  - rbac
---

# Decorators

Declarative decorators for actions, validation, authorization and event handling.

## Overview

| Decorator        | Purpose                                | Applies to            |
| ---------------- | -------------------------------------- | --------------------- |
| `@Action`        | Registers a method as a broker action  | BrokerActions methods |
| `@ZodSchema`     | Validates input with a Zod schema      | Any method            |
| `@Policy`        | Checks authorization before execution  | Any method            |
| `@EventHandler`  | Registers a method as an event handler | EventHandlers methods |
| `@Transactional` | Wraps execution in a DB transaction    | Repository methods    |
| `@ReadOnly`      | Marks an operation as read-only        | Repository methods    |

## @Action

Marks a method as a broker action for automatic registration.

### Basic usage

```typescript
import { Action, BrokerActions, InjectBroker } from "@zaytra/service-runtime";

@Injectable()
class QuotaActions extends BrokerActions {
  constructor(@InjectBroker("quota") broker: ServiceBroker) {
    super(broker);
  }

  @Action("getQuota")
  async getQuota(params: { documentId: string }): Promise<QuotaLevel> {
    return this.quotaService.getLevel(params.documentId);
  }

  @Action("reserveQuota")
  async reserveQuota(params: ReserveQuotaInput): Promise<Reservation> {
    return this.quotaService.reserve(params);
  }
}
```

### With metadata

```typescript
@Action("updateQuota", {
  description: "Update quota level for a document",
  tags: ["quota", "write"],
})
async updateQuota(params: UpdateQuotaInput): Promise<QuotaLevel> {
  return this.quotaService.update(params);
}
```

### Signature

```typescript
function Action(name: string, metadata?: ActionDecoratorMetadata): MethodDecorator;

interface ActionDecoratorMetadata {
  description?: string;
  tags?: string[];
}
```

## @ZodSchema

Validates the method input with a Zod schema before execution.

### Basic usage

```typescript
import { ZodSchema, ValidationError } from "@zaytra/service-runtime";
import { z } from "zod";

const createDocumentSchema = z.object({
  title: z.string().min(1, "Title is required"),
  amount: z.number().positive("Price must be positive"),
  code: z.string().optional(),
});

class DocumentActions extends BrokerActions {
  @Action("createDocument")
  @ZodSchema(createDocumentSchema)
  async createDocument(params: z.infer<typeof createDocumentSchema>): Promise<Document> {
    // params is validated and typed
    return this.documentService.create(params);
  }
}
```

### Validation error

On a validation failure, `ValidationError` is thrown:

```typescript
try {
  await broker.call("documents.createDocument", {
    title: "", // Too short
    amount: -10, // Negative
  });
} catch (error) {
  if (error instanceof ValidationError) {
    console.log(error.errors);
    // [
    //   { code: "INVALID_INPUT", message: "Title is required", field: ["title"] },
    //   { code: "INVALID_INPUT", message: "Price must be positive", field: ["amount"] }
    // ]
  }
}
```

### Nested objects

```typescript
const invoiceSchema = z.object({
  contactId: z.string().uuid(),
  items: z.array(z.object({
    documentId: z.string().uuid(),
    quantity: z.number().int().positive(),
  })).min(1, "At least one item required"),
  billingAddress: z.object({
    street: z.string().min(1),
    city: z.string().min(1),
    postalCode: z.string().min(1),
  }),
});

@Action("createInvoice")
@ZodSchema(invoiceSchema)
async createInvoice(params: z.infer<typeof invoiceSchema>): Promise<Invoice> {
  return this.invoiceService.create(params);
}
```

### Signature

```typescript
function ZodSchema<T extends z.ZodType>(schema: T): MethodDecorator;
```

## @Policy

Checks authorization before the method executes. For a workflow or saga entrypoint, policies are
checked via `ServiceBroker` before the workflow starts.

Transaction scripts do not declare `@Policy`. Authorization belongs to the durable entrypoint
workflow or saga that owns the mutation. Scripts remain context-independent business operations and
may be reused only behind an authorized entrypoint.

### Basic usage

```typescript
import { Policy, AuthorizationError, type Authorizable } from "@zaytra/service-runtime";

@Injectable()
class DocumentActions extends BrokerActions implements Authorizable {
  readonly authProvider: AuthProvider;

  constructor(
    @InjectBroker("documents") broker: ServiceBroker,
    @Inject(AUTH_PROVIDER) authProvider: AuthProvider,
  ) {
    super(broker);
    this.authProvider = authProvider;
  }

  @Action("deleteDocument")
  @Policy<DeleteDocumentInput>({
    resource: "document",
    action: "delete",
    organizationId: (self, params) => params.organizationId,
  })
  async deleteDocument(params: DeleteDocumentInput): Promise<void> {
    // Only executed if authorization passes
    return this.documentService.delete(params.id);
  }
}
```

### Workflow and Saga Policies

Apply `@Policy` to the `run` method together with `@Workflow` or `@Saga`. The workflow class does
not need an `AuthProvider`. `@Workflow`/`@Saga` must be the top decorator, with all `@Policy`
decorators below it.

The root workflow manually declares its own policies and all policies required by nested workflows.
The broker evaluates that complete list against the verified shared Admin Context before starting
DBOS:

```typescript
@Injectable()
class ProjectUpdateSaga extends BrokerSaga<ProjectUpdateInput, ProjectUpdateOutput> {
  @Saga("projectUpdate")
  @Policy<ProjectUpdateInput>({
    resource: "org.projects",
    action: "write",
    organizationId: (_self, input) => input.organizationId,
  })
  // Policy required by a nested workflow, repeated explicitly on the root.
  @Policy<ProjectUpdateInput>({
    resource: "org.access",
    action: "read",
    organizationId: (_self, input) => input.organizationId,
  })
  async run(
    input: ProjectUpdateInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<ProjectUpdateOutput> {
    if (!workflowContext) throw new Error("Workflow context is required");
    await this.broker.runWorkflow("documents.nestedUpdate", nestedInput, nestedIdempotency, {
      workflowContext,
    });
  }
}
```

The full Admin Context is used only by the root pre-check. DBOS persists only `subject`,
`organizationId`, and optional `projectId`; JWT claims and the permission list are never included.

Workflow pre-check policies must use `organizationId`. Any `organizationName` scope fails closed
because the Admin Context snapshot contains no trusted organization-name binding. IAM can resolve a
name only during direct `iam.authorize` evaluation.

A nested workflow skips its own policies on the first invocation because the root already declared
and checked them. If DBOS recovers either the root or a nested workflow/saga, that recovered
entrypoint checks all of its own policies against current IAM state through `iam.authorize`. No ALS
is used.

### With Domain

For fine-grained access control with domains (e.g. permissions of a specific project):

```typescript
@Action("updateAmount")
@Policy<UpdateAmountInput>({
  resource: "document",
  action: "update",
  organizationId: (self, params) => params.organizationId,
  domain: (self, params) => `project:${params.projectId}`,
})
async updateAmount(params: UpdateAmountInput): Promise<Document> {
  return this.documentService.updateAmount(params);
}
```

### With Service-Linked Resource Protection

`@Policy` contains only RBAC context. Mutations of resources whose lifecycle can be owned by another
service add the independent `@ProtectedResource` decorator. Decorator order keeps RBAC as the outer,
first check:

```typescript
@Policy<UpdateApplicationInput>({
  resource: "org.applications",
  action: "write",
  organizationId: (_self, params) => params.organizationId,
})
@ProtectedResource<[UpdateApplicationInput], ApplicationActions>((params) => ({
  organizationId: params.organizationId,
  resourceKind: "application",
  resourceId: params.applicationId,
  ownerType: "project",
  ownerId: params.projectId,
}))
async updateApplication(params: UpdateApplicationInput): Promise<Application> {
  return this.applicationService.update(params);
}
```

`@ProtectedResource` is fail-closed when it cannot resolve a concrete resource. `ownerType` and
`ownerId` are optional for the general Admin path, but for a linked service's owner claim they must
be passed together. IAM checks the active binding independently from Casbin. The linked-service
caller comes only from trusted broker context and is never supplied through decorator params.

Collection operations and resource creation do not use `@ProtectedResource`, because no protected
resource identity exists yet.

### Authorization Error

On an authorization failure, `AuthorizationError` is thrown:

```typescript
try {
  await broker.call("documents.deleteDocument", {
    id: documentId,
    organizationId: orgId,
  });
} catch (error) {
  if (error instanceof AuthorizationError) {
    console.log(error.resource); // "document"
    console.log(error.action); // "delete"
    console.log(error.errors);
    // [{ code: "FORBIDDEN", message: "Access denied", field: null }]
  }
}
```

### Signature

```typescript
function Policy<TParams>(options: PolicyOptions<TParams>): MethodDecorator;

interface PolicyOptions<TParams> {
  resource: string;
  action: string;
  organizationId: (self: Authorizable, params: TParams) => string;
  domain?: (self: Authorizable, params: TParams) => string;
}

function ProtectedResource<TArgs extends unknown[], TSelf extends Authorizable>(
  resolver: ProtectedResourceRef | ((...args: TArgs) => ProtectedResourceRef | null | undefined),
): MethodDecorator;

interface Authorizable {
  readonly authProvider: AuthProvider;
}

interface Authorizer {
  authorize(params: AuthorizeParams): Promise<boolean>;
}

interface AuthProvider extends Authorizer {
  authorizeProtectedResource(params: { protectedResource: ProtectedResourceRef }): Promise<boolean>;
  getCurrentUserId(): string | null;
}
```

### AuthProvider Implementation

```typescript
// Typically provided by @zaytra/rbac
@Injectable()
class CasbinAuthProvider implements AuthProvider {
  constructor(
    private enforcer: Enforcer,
    private contextService: RequestContextService,
  ) {}

  async authorize(params: AuthorizeParams): Promise<boolean> {
    const userId = this.getCurrentUserId();
    if (!userId) return false;

    const { resource, action, organizationId, domain } = params;

    // Casbin enforcement: user, resource, action, org, domain
    return this.enforcer.enforce(userId, resource, action, organizationId, domain ?? "*");
  }

  getCurrentUserId(): string | null {
    return this.contextService.getUserId();
  }
}
```

## @EventHandler

Marks a method as an event handler for automatic registration.

### Basic Usage

```typescript
import { EventHandler, EventHandlers, InjectBroker } from "@zaytra/service-runtime";

@Injectable()
class QuotaEventHandlers extends EventHandlers {
  constructor(@InjectBroker("quota") broker: ServiceBroker) {
    super(broker);
  }

  @EventHandler("invoice.created")
  async onInvoiceCreated(event: InvoiceCreatedEvent): Promise<void> {
    await this.quotaService.reserveQuota(event.items);
  }

  @EventHandler("invoice.cancelled")
  async onInvoiceCancelled(event: InvoiceCancelledEvent): Promise<void> {
    await this.quotaService.releaseQuota(event.items);
  }
}
```

### With Retry Policy

```typescript
@EventHandler("charge.failed", {
  retryPolicy: {
    maxAttempts: 3,
    intervalSeconds: 5,
    backoffRate: 2,  // Exponential: 5s, 10s, 20s
  },
})
async onChargeFailed(event: ChargeFailedEvent): Promise<void> {
  await this.notificationService.sendChargeFailedEmail(event.invoiceId);
}
```

### Signature

```typescript
function EventHandler(eventName: string, options?: EventHandlerOptions): MethodDecorator;

interface EventHandlerOptions {
  retryPolicy?: {
    maxAttempts: number;
    intervalSeconds: number;
    backoffRate?: number; // Default: 1 (linear)
  };
}
```

## @Transactional / @ReadOnly

Transactional decorators for repository methods. For details, see
[[specs/docs/packages/service-runtime/transaction-manager]].

### @Transactional

```typescript
import { Transactional } from "@zaytra/service-runtime";

class DocumentRepository {
  @Transactional()
  async create(data: NewDocument): Promise<Document> {
    // Wrapped in transaction
    return this.connection.insert(documents).values(data).returning();
  }

  @Transactional()
  async updateWithVersions(
    documentId: string,
    documentData: Partial<Document>,
    versions: NewDocumentVersion[],
  ): Promise<Document> {
    // All operations in same transaction
    await this.connection.update(documents).set(documentData).where(eq(documents.id, documentId));

    for (const version of versions) {
      await this.connection.insert(documentVersions).values({
        ...version,
        documentId,
      });
    }

    return this.findById(documentId);
  }
}
```

### @ReadOnly

```typescript
import { ReadOnly } from "@zaytra/service-runtime";

class DocumentRepository {
  @ReadOnly()
  async findById(id: string): Promise<Document | null> {
    // Uses existing tx if present, otherwise direct db
    const result = await this.connection.select().from(documents).where(eq(documents.id, id));
    return result[0] ?? null;
  }

  @ReadOnly()
  async search(query: string, limit: number): Promise<Document[]> {
    return this.connection
      .select()
      .from(documents)
      .where(ilike(documents.title, `%${query}%`))
      .limit(limit);
  }
}
```

## Decorator Composition

Decorators can be combined to get the full behavior:

```typescript
@Injectable()
class InvoiceActions extends BrokerActions implements Authorizable {
  readonly authProvider: AuthProvider;

  @Action("createInvoice")
  @ZodSchema(createInvoiceSchema)
  @Policy<CreateInvoiceInput>({
    resource: "invoice",
    action: "create",
    organizationId: (_, params) => params.organizationId,
    domain: (_, params) => `project:${params.projectId}`,
  })
  async createInvoice(params: CreateInvoiceInput): Promise<Invoice> {
    // 1. Input validated by @ZodSchema
    // 2. Authorization checked by @Policy
    // 3. Method executed
    return this.invoiceService.create(params);
  }
}
```

**Execution order:**

1. `@ZodSchema` validates input
2. `@Policy` checks authorization
3. Method body executes

If validation fails, authorization is not checked. If authorization fails, the method is not called.

## Type Definitions

```typescript
import type {
  // Action types
  ActionDecoratorMetadata,

  // Policy types
  Authorizable,
  AuthProvider,
  AuthorizeParams,
  AuthorizeOptions,

  // Event types
  EventHandlerMetadata,
  EventHandlerOptions,

  // Error types
  UserError,
} from "@zaytra/service-runtime";
```

## Related documentation

- [[specs/docs/packages/service-runtime/base-classes]] — BrokerActions and EventHandlers base
  classes
- [[specs/docs/packages/service-runtime/service-broker]] — ServiceBroker action registration
- [[specs/docs/packages/service-runtime/transaction-manager]] — Transaction decorator details
- [[specs/docs/packages/service-runtime/errors]] — ValidationError, AuthorizationError
- [[specs/docs/packages/rbac/index|RBAC]] — Authorization system integration
