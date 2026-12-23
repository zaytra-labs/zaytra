import { Injectable } from "@nestjs/common";
import {
  InjectBroker,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  SideEffectStep,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { MaterializationWorkflowBase } from "./MaterializationWorkflowBase.js";
import type { EnqueueWorkflowInput, MaterializationWorkflowResult } from "./types.js";

abstract class EnqueueBase extends MaterializationWorkflowBase {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  protected async materializeRequest(
    input: EnqueueWorkflowInput,
    registry?: WorkflowExecutionContext,
  ): Promise<MaterializationWorkflowResult> {
    if (!registry?.commandId || !registry.requestHash) {
      throw new Error("Missing enqueue identity");
    }
    try {
      return await this.enqueue(input, registry);
    } catch (error) {
      if (input.protectedContent) {
        await this.cancelProtected(input.protectedContent.reference, input.projectId);
      }
      throw error;
    }
  }

  private async enqueue(
    input: EnqueueWorkflowInput,
    registry: WorkflowExecutionContext,
  ): Promise<MaterializationWorkflowResult> {
    if (input.data === null && input.purpose !== "TEST") {
      throw new Error("NOTIFICATION_DATA_REQUIRED");
    }
    const project = await this.loadProject({
      projectId: input.projectId,
      organizationId: input.organizationId,
    });
    const context = {
      projectId: input.projectId,
      organizationId: input.organizationId,
      locale: input.locale,
      requestId: `notification-action-${input.idempotencyKey}`,
      displayName: project.displayName,
    };
    const materialized = await this.materialize({
      context,
      params: {
        ...input,
        command: { commandId: registry.commandId, requestHash: registry.requestHash },
        // A test renders the definition's sample data.
        data: input.data ?? this.kernel.definitions.get(input.key).sampleData,
        project,
        sourceIdempotencyKey: input.idempotencyKey,
      },
    });
    if (materialized.skippedReason === "INVALID_DATA") {
      throw new Error("NOTIFICATION_DATA_INVALID");
    }
    const result: MaterializationWorkflowResult = {
      occurrenceIds: materialized.occurrenceId ? [materialized.occurrenceId] : [],
      deliveryIds: materialized.deliveryIds,
      skipped: materialized.skippedReason
        ? [{ key: input.key, reason: materialized.skippedReason }]
        : [],
    };
    for (const deliveryId of result.deliveryIds) {
      const key = "effect:delivery:" + deliveryId;
      if (await this.accepted(registry, key)) {
        continue;
      }
      await this.startDelivery(
        {
          ...context,
          deliveryId,
          ...(input.protectedContent ? { protectedContent: input.protectedContent } : {}),
        },
        registry.commandId,
      );
      await this.acknowledge(registry, key);
    }
    if (!result.deliveryIds.length && input.protectedContent) {
      await this.cancelProtected(input.protectedContent.reference, input.projectId);
    }
    return result;
  }

  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 2, backoffRate: 2 } })
  private async cancelProtected(reference: string, projectId: string) {
    await this.broker.call("iam.finishAuthDelivery", { reference, projectId, delivered: false });
  }
  @WorkflowStep({ retriesAllowed: false })
  private async accepted(registry: WorkflowExecutionContext, key: string) {
    return (
      (await this.kernel.repository.commandResults.read<boolean>(registry, key))?.value === true
    );
  }

  @WorkflowStep({ retriesAllowed: false })
  private acknowledge(registry: WorkflowExecutionContext, key: string) {
    const { txManager, commandResults } = this.kernel.repository;
    return txManager.run(() => commandResults.once(registry, key, async () => true));
  }
}

@Injectable()
export class NotificationEnqueueWorkflow extends EnqueueBase {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("enqueue", { idempotencyStrategy: "client" })
  run(input: EnqueueWorkflowInput, registry?: WorkflowExecutionContext) {
    return this.materializeRequest(input, registry);
  }
}

/** Only an IAM-authenticated delivery can continue the organization's sign-in operation. */
@Injectable()
export class NotificationAuthEnqueueWorkflow extends EnqueueBase {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  @Workflow("enqueueAuth", { idempotencyStrategy: "client" })
  async run(input: EnqueueWorkflowInput, registry?: WorkflowExecutionContext) {
    if (
      registry?.callerService !== "notifications" ||
      !input.protectedContent ||
      input.sourceService !== "iam" ||
      input.subject.type !== "applicationAuth"
    ) {
      throw Error("INVALID_PROTECTED_NOTIFICATION");
    }
    return this.materializeRequest(input, registry);
  }
}
