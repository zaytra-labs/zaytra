---
tags:
  - dbos
  - workflow
  - durable
  - decorator
related:
  - dbos/index
  - dbos/registry
  - dbos/errors
  - service-runtime/base-classes
---

# Workflows

Durable workflows with step-by-step execution and automatic persistence.

## Overview

Workflows are durable functions that survive failures and resume from the last checkpoint. Each step
result is persisted, and on replay completed steps return their stored results without re-executing.

## Repository Access Boundary

Workflow classes must not access a repository directly. A workflow step must delegate local domain
reads and writes to a script through the service kernel
(`kernel.runScript(Script, params, context)`). This rule applies to pre-validation and read-only
steps as well as to transactional write steps.

Repositories obtain the tenant scope (`projectId`, locale, actor) from `ServiceContext` via
AsyncLocalStorage. A durable workflow may resume without the original request context; passing the
workflow's persisted context to `kernel.runScript()` reconstructs that context when necessary.
Therefore direct `kernel.repository.*` calls from a workflow may use a missing or wrong tenant scope
on replay and are forbidden.

`@TransactionalStep()` remains the database-write boundary. The script it invokes performs only
local database work; `@SideEffectStep()` and child-workflow methods perform external delivery only
after the required transactional step has committed.

## BaseWorkflow

Abstract base class for simple durable workflows:

```typescript
import {
  BaseWorkflow,
  SideEffectStep,
  Workflow,
  WorkflowStep,
  WorkflowRegistry,
} from "@zaytra/workflow-runtime";

@Injectable()
class ProjectCreateWorkflow extends BaseWorkflow<ProjectCreateInput, ProjectCreateOutput> {
  constructor(
    registry: WorkflowRegistry,
    private readonly projectService: ProjectService,
    private readonly emailService: EmailService,
  ) {
    super(registry, "project"); // Service name prefix
  }

  @Workflow("projectCreate")
  async run(input: ProjectCreateInput): Promise<ProjectCreateOutput> {
    const projectId = await this.generateProjectId();
    await this.createProject(projectId, input);
    await this.sendWelcomeEmail(input.email);
    return { projectId };
  }

  @WorkflowStep()
  private async generateProjectId(): Promise<string> {
    return uuidv7(); // Durable: same ID on replay
  }

  @WorkflowStep({ retry: { maxAttempts: 3, intervalSeconds: 1, backoffRate: 2 } })
  private async createProject(projectId: string, input: ProjectCreateInput): Promise<void> {
    await this.projectService.create(projectId, input);
  }

  @SideEffectStep({ retriesAllowed: false }) // Fire-and-forget external effect
  private async sendWelcomeEmail(email: string): Promise<void> {
    await this.emailService.send(email, "welcome");
  }
}
```

## @Workflow Decorator

Marks the `run()` method as the workflow entrypoint:

```typescript
@Workflow(name: string, options?: WorkflowOptions)
```

### Parameters

```typescript
interface WorkflowOptions {
  idempotencyStrategy?: "client" | "workflow" | "content";
  compensationRetryPolicy?: RetryPolicy;
  onCompensationExhausted?: OnCompensationExhausted;
}
```

### Naming

A workflow is registered under the qualified name `{serviceName}.{name}`.

```typescript
class ProjectWorkflow extends BaseWorkflow<...> {
  constructor(registry: WorkflowRegistry) {
    super(registry, "project");  // Service name
  }

  @Workflow("projectCreate")  // Registered as "project.projectCreate"
  async run(input: Input): Promise<Output> { ... }
}
```

**Important:** For `WorkflowRegistry.start()` to work, the decorated method must be named `run`.

## @WorkflowStep Decorator

Marks a method as a durable workflow step:

```typescript
@WorkflowStep(options?: WorkflowStepOptions)
```

### Parameters

```typescript
interface WorkflowStepOptions {
  name?: string; // Step name for logging
  timeoutMs?: number; // Execution timeout (default: 30000)
  retry?: RetryPolicy; // Retry configuration
  retriesAllowed?: boolean; // Enable/disable retries (default: true)
}
```

### Step Behavior

| Behavior             | Description                                           |
| -------------------- | ----------------------------------------------------- |
| **Timeout**          | Non-retryable `StepTimeoutError` thrown on timeout    |
| **Retryable errors** | Network/transient errors trigger DBOS automatic retry |
| **Fatal errors**     | Business logic errors skip retry, fail immediately    |
| **Durable**          | Results persisted, skipped on workflow replay         |

### Automatic compensation

`@WorkflowStep()` and `@SideEffectStep()` automatically become compensable if the class contains a
`compensate<MethodName>` method. After a failure, `@Workflow` invokes the compensations of
successfully completed steps in reverse order, passing them the original arguments. Regular
compensations run as durable `DBOS.runStep()` calls, after which the workflow rethrows the original
error.

```typescript
@Workflow("projectProvision")
async run(input: ProjectProvisionInput): Promise<ProjectProvisionOutput> {
  await this.provisionAccess(input);
  await this.createAssetGroup(input.projectId);
  return { projectId: input.projectId };
}

@SideEffectStep()
private async provisionAccess(input: ProjectProvisionInput): Promise<void> {
  await this.broker.call("iam.provisionProjectAccess", input);
}

private async compensateProvisionAccess(input: ProjectProvisionInput): Promise<void> {
  await this.broker.call("iam.removeProjectAccess", {
    organizationId: input.organizationId,
    projectId: input.projectId,
  });
}
```

If the original step is marked `@TransactionalStep()`, its compensation method must also be marked
`@TransactionalStep()`. Such a compensation is called directly from the workflow body and creates
its own atomic transaction with a DBOS checkpoint; it is never wrapped in `DBOS.runStep()`.

```typescript
@TransactionalStep()
private createProject(input: ProjectCreateInput, projectId: string) {
  return this.kernel.runScript(ProjectCreateScript, { ...input, projectId }, input.context);
}

@TransactionalStep()
private compensateCreateProject(input: ProjectCreateInput, projectId: string) {
  return this.kernel.runScript(ProjectDeleteScript, { projectId }, input.context);
}
```

If a local record may be deleted only after its external dependencies have been successfully undone,
the external step is declared with `stopCompensationOnFailure: true`. Once that step's compensation
is exhausted, the reverse pass stops and earlier steps, including the local record, are not
compensated. The workflow fails with `WorkflowCompensationError` and preserves its state for
intervention.

For an external effect with an ambiguous outcome, `compensateOnFailure: true` registers the
compensation after the forward step's configured retries are exhausted. This allows a transient
failure to be retried first, and then an effect that may have completed on the target side before
the response was lost to be safely undone.

If the target side explicitly confirms that the effect was not applied, the step must throw
`SideEffectNotAppliedError`. The error may be created with `retryable: true` for a transient
rejection, but after all attempts are exhausted such a step is not registered for compensation. If
at least one of the attempts was an ambiguous failure, `compensateOnFailure` still applies.

After reaching the irreversible business point of readiness, the workflow must call
`commitWorkflowCompensations()`. Steps completed before this boundary are no longer compensated if
subsequent delivery of events or notifications fails. The call is a deterministic part of the
workflow body and on replay runs at the same place after step results are restored.

### Retry Configuration

```typescript
@SideEffectStep({
  retry: {
    maxAttempts: 5,        // Total attempts (1 = no retry)
    intervalSeconds: 2,    // Initial delay between retries
    backoffRate: 2,        // Exponential: 2s, 4s, 8s, 16s
  }
})
private async callExternalApi(): Promise<Response> {
  return fetch(apiUrl);
}
```

### Timeout Configuration

```typescript
@SideEffectStep({ timeoutMs: 60_000 })  // 60 second timeout
private async longRunningOperation(): Promise<void> {
  // Access abort signal
  const signal = getSignal();
  await fetch(url, { signal });
}
```

### Fire-and-Forget Steps

```typescript
@SideEffectStep({ retriesAllowed: false })
private async sendNotification(): Promise<void> {
  // Non-critical: failure doesn't affect workflow
  await this.notificationService.send(message);
}
```

## @SideEffectStep Decorator

`@SideEffectStep()` is a semantic specialization of `@WorkflowStep()` for direct external I/O:
broker calls, HTTP APIs, S3, email, and webhooks. It is a real durable DBOS step and supports the
same retry and timeout options. Use it only after the required local transactional steps commit.

## @ChildWorkflowStep Decorator

`@ChildWorkflowStep()` marks a method that starts a child workflow or saga. It stores semantic
metadata only: it does not wrap the method and does not create a DBOS step. Call the method directly
from the parent workflow body and provide deterministic `parentWorkflowId`, `stepId`, and `callId`.
Never combine it with `@WorkflowStep()`, `@SideEffectStep()` or `@TransactionalStep()`.

## Workflow execution flow

```
┌─────────────────────────────────────────────────────────────────┐
│  Workflow: projectCreate                                           │
├─────────────────────────────────────────────────────────────────┤
│                                                                  │
│  Input: { name: "My Project", email: "user@example.com" }         │
│                                                                  │
│  Step 1: generateProjectId()                                       │
│    ├── Execute: uuidv7() → "project_abc123"                        │
│    └── Persist: step_result["generateProjectId"] = "project_abc123" │
│                                                                  │
│  Step 2: createProject("project_abc123", input)                      │
│    ├── Execute: projectService.create(...)                         │
│    └── Persist: step_result["createProject"] = void                │
│                                                                  │
│  Step 3: sendWelcomeEmail("user@example.com")                    │
│    ├── Execute: emailService.send(...)                           │
│    └── Persist: step_result["sendWelcomeEmail"] = void           │
│                                                                  │
│  Output: { projectId: "project_abc123" }                             │
│                                                                  │
└─────────────────────────────────────────────────────────────────┘
```

## Replay behaviour

When a workflow is replayed after a crash or restart:

```typescript
@Workflow("projectCreate")
async run(input: ProjectCreateInput): Promise<ProjectCreateOutput> {
  // Step 1: Already completed → returns stored "project_abc123"
  const projectId = await this.generateProjectId();

  // Step 2: Already completed → skipped
  await this.createProject(projectId, input);

  // Step 3: NOT completed (crashed here) → executes now
  await this.sendWelcomeEmail(input.email);

  return { projectId };
}
```

**Key principle:** steps must be deterministic. The same inputs produce the same outputs.

## Non-deterministic operations

Wrap non-deterministic operations in steps:

```typescript
// BAD: Non-deterministic outside step
@Workflow("example")
async run(input: Input): Promise<Output> {
  const id = uuidv7();  // Different on replay!
  await this.doSomething(id);
}

// GOOD: Non-deterministic inside step
@Workflow("example")
async run(input: Input): Promise<Output> {
  const id = await this.generateId();  // Same on replay
  await this.doSomething(id);
}

@WorkflowStep()
private async generateId(): Promise<string> {
  return uuidv7();  // Persisted, returns same value on replay
}
```

## Complete example

```typescript
import {
  BaseWorkflow,
  SideEffectStep,
  Workflow,
  WorkflowStep,
  WorkflowRegistry,
  RetryableError,
  FatalError,
} from "@zaytra/workflow-runtime";
import { Injectable } from "@nestjs/common";

interface FileProcessInput {
  fileId: string;
  userId: string;
}

interface FileProcessOutput {
  thumbnailUrl: string;
  metadata: object;
}

@Injectable()
export class FileProcessWorkflow extends BaseWorkflow<FileProcessInput, FileProcessOutput> {
  constructor(
    registry: WorkflowRegistry,
    private readonly storage: StorageService,
    private readonly processor: ProcessorService,
    private readonly notifications: NotificationService,
  ) {
    super(registry, "media");
  }

  @Workflow("processFile")
  async run(input: FileProcessInput): Promise<FileProcessOutput> {
    // Step 1: Download file
    const file = await this.downloadFile(input.fileId);

    // Step 2: Extract metadata
    const metadata = await this.extractMetadata(file);

    // Step 3: Generate thumbnail
    const thumbnailUrl = await this.generateThumbnail(file, input.fileId);

    // Step 4: Notify user (non-critical)
    await this.notifyUser(input.userId, thumbnailUrl);

    return { thumbnailUrl, metadata };
  }

  @SideEffectStep({ timeoutMs: 60_000 })
  private async downloadFile(fileId: string): Promise<Buffer> {
    try {
      return await this.storage.download(fileId);
    } catch (error) {
      if (error.code === "NOT_FOUND") {
        throw new FatalError("File not found", undefined, "FILE_NOT_FOUND");
      }
      throw new RetryableError("Storage unavailable", error);
    }
  }

  @WorkflowStep()
  private async extractMetadata(file: Buffer): Promise<object> {
    return this.processor.extractMetadata(file);
  }

  @SideEffectStep({
    retry: { maxAttempts: 3, intervalSeconds: 5, backoffRate: 2 },
  })
  private async generateThumbnail(file: Buffer, fileId: string): Promise<string> {
    const thumbnail = await this.processor.generateThumbnail(file);
    return this.storage.upload(`thumbnails/${fileId}`, thumbnail);
  }

  @SideEffectStep({ retriesAllowed: false })
  private async notifyUser(userId: string, thumbnailUrl: string): Promise<void> {
    await this.notifications.send(userId, {
      type: "FILE_PROCESSED",
      thumbnailUrl,
    });
  }
}
```

## Broker Integration

Use `BrokerWorkflows` from `@zaytra/service-runtime` for broker integration:

```typescript
import { BrokerWorkflows, InjectBroker, SideEffectStep, Workflow } from "@zaytra/service-runtime";

@Injectable()
class FileCleanupWorkflow extends BrokerWorkflows<string, CleanupResult> {
  constructor(@InjectBroker("media") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("fileCleanup")
  async run(fileId: string): Promise<CleanupResult> {
    await this.deleteFile(fileId);
    await this.notifyCleanup(fileId);
    return { cleaned: true };
  }

  @SideEffectStep()
  private async deleteFile(fileId: string) {
    await this.broker.call("storage.deleteFile", { fileId });
  }

  @SideEffectStep({ retriesAllowed: false })
  private async notifyCleanup(fileId: string) {
    await this.broker.call("notifications.send", { type: "file_cleaned", fileId });
  }
}
```

## Related documentation

- [[specs/docs/packages/workflow-runtime/index]] — Package overview
- [[specs/docs/packages/workflow-runtime/sagas]] — Workflows with automatic compensation
- [[specs/docs/packages/workflow-runtime/registry]] — Starting and monitoring workflows
- [[specs/docs/packages/workflow-runtime/errors]] — Error handling and retry policies
- [[specs/docs/packages/service-runtime/base-classes]] — BrokerWorkflows integration
