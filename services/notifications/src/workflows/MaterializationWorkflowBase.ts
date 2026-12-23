import {
  BrokerWorkflows,
  DBOS,
  WorkflowStep,
  type IdempotencyContext,
  type ServiceBroker,
} from "@zaytra/service-runtime";
import { loadNotificationProject } from "../infrastructure/templates/loadNotificationProject.js";
import {
  NotificationProjectUnavailableError,
  type ProjectEnvelope,
} from "../infrastructure/templates/ProjectEnvelope.js";
import { Kernel } from "../kernel/Kernel.js";
import type { RunScriptContext } from "../kernel/types.js";
import {
  MaterializeNotificationScript,
  type MaterializeNotificationParams,
  type MaterializeNotificationResult,
} from "../scripts/index.js";
import type { DeliveryWorkflowInput } from "./types.js";

export abstract class MaterializationWorkflowBase extends BrokerWorkflows {
  protected constructor(broker: ServiceBroker) {
    super(broker);
  }

  protected get kernel(): Kernel {
    return Kernel.getInstance();
  }

  /**
   * The `project` envelope every notification of the workflow renders with. Only a failed broker
   * call is retried; a missing project, one outside the organization or an invalid profile fails
   * the workflow at once.
   */
  protected async loadProject(input: {
    projectId: string;
    organizationId: string;
  }): Promise<ProjectEnvelope> {
    const loaded = await this.readProject(input);
    if ("unavailable" in loaded) {
      throw new NotificationProjectUnavailableError(loaded.unavailable);
    }
    return loaded.project;
  }

  @WorkflowStep({ retry: { maxAttempts: 5, intervalSeconds: 2, backoffRate: 2 } })
  private async readProject(input: {
    projectId: string;
    organizationId: string;
  }): Promise<{ project: ProjectEnvelope } | { unavailable: string }> {
    try {
      return {
        project: await loadNotificationProject(
          this.broker,
          input.projectId,
          input.organizationId,
          true,
        ),
      };
    } catch (error) {
      if (error instanceof NotificationProjectUnavailableError) {
        return { unavailable: error.message };
      }
      throw error;
    }
  }

  @WorkflowStep({ retriesAllowed: false })
  protected materialize(input: {
    params: MaterializeNotificationParams;
    context: RunScriptContext;
  }): Promise<MaterializeNotificationResult> {
    return this.kernel.runScript(MaterializeNotificationScript, input.params, input.context);
  }

  protected async startDelivery(
    input: DeliveryWorkflowInput,
    workflowId = DBOS.workflowID,
  ): Promise<string> {
    const idempotency: IdempotencyContext = workflowId
      ? {
          source: "workflow",
          organizationId: input.organizationId,
          workflowId,
          stepId: "notifications.startDelivery",
          callId: input.deliveryId,
        }
      : {
          source: "content",
          organizationId: input.organizationId,
          resourceId: input.deliveryId,
          operation: "notifications.deliver",
          content: input,
        };
    const started = await this.broker.startWorkflow("notifications.deliver", input, idempotency, {
      workflowContext: {
        scope: {
          kind: "organization",
          organizationId: input.organizationId,
          projectId: input.projectId,
        },
      },
    });
    return started.workflowId;
  }
}
