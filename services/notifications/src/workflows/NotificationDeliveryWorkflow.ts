import { Injectable, Logger } from "@nestjs/common";
import type { Apps, Notifications } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  RetryableError,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  SideEffectStep,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import {
  DeliveryExecutionScript,
  type DeliveryExecutionParams,
  type DeliveryExecutionResult,
} from "../scripts/index.js";
import type {
  NotificationProviderDeliveryInput,
  ProviderOutcome,
} from "./NotificationProviderDeliveryWorkflow.js";
import type { DeliveryWorkflowInput } from "./types.js";

type ProviderSuccessOutcome = Extract<ProviderOutcome, { status: "ACCEPTED" | "DELIVERED" }>;

type ProviderFailureOutcome = Extract<
  ProviderOutcome,
  {
    status: "UNKNOWN" | "FAILED_PERMANENT" | "DEAD" | "BLOCKED_NO_PROVIDER";
  }
>;

export function protectedCompletion(
  input: DeliveryWorkflowInput,
  result: "unbound" | "delivered" | "failed",
) {
  return {
    reference: input.protectedContent!.reference,
    projectId: input.projectId,
    ...(result === "unbound" ? {} : { deliveryId: input.deliveryId }),
    delivered: result === "delivered",
  };
}

const logger = new Logger("NotificationDeliveryWorkflow");

@Injectable()
export class NotificationDeliveryWorkflow extends BrokerWorkflows {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  @Workflow("deliver", { idempotencyStrategy: "content" })
  async run(input: DeliveryWorkflowInput): Promise<{ status: string }> {
    let claimed: DeliveryExecutionResult;
    try {
      claimed = await this.stepScript(input, {
        operation: "claimAndRender",
        deliveryId: input.deliveryId,
      });
    } catch (error) {
      await this.stepScript(input, {
        operation: "recordPreflightFailure",
        deliveryId: input.deliveryId,
        errorKind: "VALIDATION",
        errorCode: toErrorCode(error),
      });
      if (input.protectedContent) {
        // Only cancel content still awaiting its first binding. A replay may own it already.
        await this.finishContent(input, "unbound");
      }
      return { status: "FAILED_PERMANENT" };
    }
    if (!("claimed" in claimed) || !claimed.claimed) {
      return { status: "not-runnable" };
    }
    if (!input.protectedContent) {
      return this.deliverClaimed(input, claimed);
    }
    const protectedContent = input.protectedContent;
    const delivery = claimed.input;
    const binding: Notifications.NotificationContentBinding = {
      ...protectedContent,
      projectId: input.projectId,
      organizationId: input.organizationId,
      deliveryId: input.deliveryId,
      notificationKey: delivery.notificationKey,
      channel: delivery.channel,
      recipient: delivery.channel === "EMAIL" ? delivery.to[0]!.email : delivery.to,
    };
    const rendered = {
      ...claimed,
      input: { ...delivery, metadata: { ...delivery.metadata, protectedContent } },
    };
    return runProtectedDelivery({
      bind: () => this.bindContent(binding),
      deliver: (onDispatch) => this.deliverClaimed(input, rendered, onDispatch),
      fail: (status, errorCode) =>
        this.stepScript(input, {
          operation: "finalizeFailure",
          deliveryId: input.deliveryId,
          status,
          errorKind: status === "UNKNOWN" ? "UNKNOWN" : "VALIDATION",
          errorCode,
        }),
      finish: (delivered) => this.finishContent(input, delivered ? "delivered" : "failed"),
    });
  }

  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 2, backoffRate: 2 } })
  private async bindContent(binding: Notifications.NotificationContentBinding) {
    const result = await this.broker.call<{ accepted: boolean }>("iam.bindAuthDelivery", binding);
    return result.accepted === true;
  }

  @SideEffectStep({ retry: { maxAttempts: 3, intervalSeconds: 2, backoffRate: 2 } })
  private async finishContent(
    input: DeliveryWorkflowInput,
    result: "unbound" | "delivered" | "failed",
  ) {
    await this.broker.call("iam.finishAuthDelivery", protectedCompletion(input, result));
  }

  private async deliverClaimed(
    input: DeliveryWorkflowInput,
    rendered: Extract<DeliveryExecutionResult, { claimed: true }>,
    onDispatch?: () => void,
  ): Promise<{ status: string }> {
    let routes: Apps.CapabilityRoute[];
    try {
      routes = await this.stepListRoutes({
        projectId: input.projectId,
        operation: "deliver",
      });
    } catch (error) {
      const attempt = await this.stepScript(input, {
        operation: "createAttempt",
        deliveryId: input.deliveryId,
        workflowId: DBOS.workflowID ?? `notifications.deliver:${input.deliveryId}`,
      });
      if (!("attemptId" in attempt)) {
        throw new Error("NOTIFICATION_ATTEMPT_NOT_CREATED", { cause: error });
      }
      await this.stepScript(input, {
        operation: "recordAttemptFailure",
        attemptId: attempt.attemptId,
        errorKind: "TEMPORARY",
        errorCode: "CAPABILITY_DISCOVERY_FAILED",
        diagnostics: {
          cause: toErrorCode(error),
        },
      });
      await this.stepScript(input, {
        operation: "finalizeFailure",
        deliveryId: input.deliveryId,
        status: "DEAD",
        errorKind: "TEMPORARY",
        errorCode: "CAPABILITY_DISCOVERY_FAILED",
      });
      return { status: "DEAD" };
    }
    if (routes.length === 0) {
      const attempt = await this.stepScript(input, {
        operation: "createAttempt",
        deliveryId: input.deliveryId,
        workflowId: DBOS.workflowID ?? `notifications.deliver:${input.deliveryId}`,
      });
      if (!("attemptId" in attempt)) {
        throw new Error("NOTIFICATION_ATTEMPT_NOT_CREATED");
      }
      await this.stepScript(input, {
        operation: "recordAttemptFailure",
        attemptId: attempt.attemptId,
        errorKind: "CONFIGURATION",
        errorCode: "NO_ACTIVE_NOTIFICATION_PROVIDER",
      });
      await this.stepScript(input, {
        operation: "finalizeFailure",
        deliveryId: input.deliveryId,
        status: "BLOCKED_NO_PROVIDER",
        errorKind: "CONFIGURATION",
        errorCode: "NO_ACTIVE_NOTIFICATION_PROVIDER",
      });
      return { status: "BLOCKED_NO_PROVIDER" };
    }

    const channelRoutes = await this.stepFilterRoutesByChannel({
      projectId: input.projectId,
      channel: rendered.channel,
      routes,
    });
    if (channelRoutes.length === 0) {
      return this.finalize(input, []);
    }

    const workflowId = DBOS.workflowID;
    if (!workflowId) {
      throw new Error("NOTIFICATION_DELIVERY_WORKFLOW_ID_MISSING");
    }
    onDispatch?.();
    const outcomes = await Promise.all(
      channelRoutes.map((route) =>
        this.broker.runWorkflow<ProviderOutcome, NotificationProviderDeliveryInput>(
          "notifications.deliverProvider",
          {
            orderingKey: JSON.stringify([input.deliveryId, route.installationId]),
            delivery: input,
            claimed: rendered,
            route,
          },
          {
            source: "workflow",
            organizationId: input.organizationId,
            workflowId,
            stepId: "notifications.deliverProvider",
            callId: route.installationId,
          },
          {
            workflowContext: {
              scope: {
                kind: "organization",
                organizationId: input.organizationId,
                projectId: input.projectId,
              },
            },
          },
        ),
      ),
    );
    return this.finalize(input, outcomes);
  }

  /**
   * A broadcast route includes every provider of the project, so the delivery goes only to those
   * that declare the channel. A provider whose capabilities cannot be read stays: its `deliver`
   * answers UNSUPPORTED itself when the channel is not supported.
   */
  @WorkflowStep()
  private async stepFilterRoutesByChannel(input: {
    projectId: string;
    channel: Notifications.NotificationChannel;
    routes: Apps.CapabilityRoute[];
  }): Promise<Apps.CapabilityRoute[]> {
    const supported = await Promise.all(
      input.routes.map(async (route) => {
        try {
          const result = await this.broker.call<Apps.ExecuteCapabilityResult>(
            "apps.executeCapability",
            {
              projectId: input.projectId,
              capability: "notifications",
              operation: "getCapabilities",
              installationId: route.installationId,
            } satisfies Apps.ExecuteCapabilityParams,
          );
          return providerAcceptsChannel(result.data, input.channel);
        } catch (error) {
          logger.warn(
            `Capabilities of notification provider ${route.installationId} are unavailable; ` +
              `the delivery goes to it: ${toErrorCode(error)}`,
          );
          return true;
        }
      }),
    );
    return input.routes.filter((_route, index) => supported[index]);
  }

  private async finalize(
    input: DeliveryWorkflowInput,
    outcomes: readonly ProviderOutcome[],
  ): Promise<{ status: string }> {
    const eligible = outcomes.filter((outcome) => outcome.status !== "UNSUPPORTED");
    if (eligible.length === 0) {
      await this.stepScript(input, {
        operation: "finalizeFailure",
        deliveryId: input.deliveryId,
        status: "BLOCKED_NO_PROVIDER",
        errorKind: "CONFIGURATION",
        errorCode: "NO_PROVIDER_SUPPORTS_CHANNEL",
      });
      return { status: "BLOCKED_NO_PROVIDER" };
    }

    const successful = eligible.filter(
      (outcome): outcome is ProviderSuccessOutcome =>
        outcome.status === "ACCEPTED" || outcome.status === "DELIVERED",
    );
    if (successful.length === eligible.length) {
      const state = successful.every((outcome) => outcome.status === "DELIVERED")
        ? "DELIVERED"
        : "ACCEPTED";
      const provider = eligible.length === 1 ? successful[0] : undefined;
      await this.stepScript(input, {
        operation: "finalizeSuccess",
        deliveryId: input.deliveryId,
        state,
        providerCode: provider?.providerCode,
        providerSlotId: provider?.providerSlotId,
        providerMessageId: provider?.providerMessageId,
      });
      return { status: state };
    }
    if (successful.length > 0) {
      await this.stepScript(input, {
        operation: "finalizeFailure",
        deliveryId: input.deliveryId,
        status: "UNKNOWN",
        errorKind: "PARTIAL",
        errorCode: "PARTIAL_PROVIDER_FAILURE",
      });
      return { status: "UNKNOWN" };
    }

    const failure = selectAggregateFailure(eligible as readonly ProviderFailureOutcome[]);
    await this.stepScript(input, {
      operation: "finalizeFailure",
      deliveryId: input.deliveryId,
      status: failure.status,
      errorKind: failure.errorKind,
      errorCode: failure.errorCode,
      providerCode: eligible.length === 1 ? failure.providerCode : undefined,
      providerSlotId: eligible.length === 1 ? failure.providerSlotId : undefined,
      providerMessageId: eligible.length === 1 ? failure.providerMessageId : undefined,
    });
    return { status: failure.status };
  }

  @WorkflowStep({ retriesAllowed: false })
  private stepScript(
    context: DeliveryWorkflowInput,
    params: DeliveryExecutionParams,
  ): Promise<DeliveryExecutionResult> {
    return this.kernel.runScript(DeliveryExecutionScript, params, context);
  }

  @WorkflowStep({
    retry: {
      maxAttempts: 5,
      intervalSeconds: 2,
      backoffRate: 2,
    },
  })
  private async stepListRoutes(input: {
    projectId: string;
    operation: string;
  }): Promise<Apps.CapabilityRoute[]> {
    try {
      const result = await this.broker.call<Apps.ListCapabilityRoutesResult>(
        "apps.listCapabilityRoutes",
        {
          projectId: input.projectId,
          capability: "notifications",
          operation: input.operation,
        } satisfies Apps.ListCapabilityRoutesParams,
      );
      return result.routes;
    } catch (error) {
      throw new RetryableError(
        "Notification capability discovery failed",
        error instanceof Error ? error : undefined,
      );
    }
  }
}

/**
 * Whether a provider with these capabilities receives a delivery of the channel. Capabilities
 * without a channel list do not exclude the provider: its `deliver` answers UNSUPPORTED itself.
 */
export function providerAcceptsChannel(
  capabilities: unknown,
  channel: Notifications.NotificationChannel,
): boolean {
  const channels = (capabilities as Partial<Notifications.NotificationProviderCapabilities> | null)
    ?.channels;
  return !Array.isArray(channels) || channels.includes(channel);
}

/** Only release content bound to this delivery. Preserve the proof after a possible send. */
export async function runProtectedDelivery(steps: {
  bind(): Promise<boolean>;
  deliver(onDispatch: () => void): Promise<{ status: string }>;
  fail(status: "UNKNOWN" | "FAILED_PERMANENT", code: string): Promise<unknown>;
  finish(delivered: boolean): Promise<void>;
}): Promise<{ status: string }> {
  const interrupted = async (dispatched: boolean, errorCode: string) => {
    const status = dispatched ? "UNKNOWN" : "FAILED_PERMANENT";
    try {
      await steps.fail(status, errorCode);
    } finally {
      await steps.finish(dispatched);
    }
    return { status };
  };
  let bound: boolean;
  try {
    bound = await steps.bind();
  } catch {
    // A reply can be lost after binding. IAM checks this exact delivery ID.
    return interrupted(false, "PROTECTED_BIND_FAILED");
  }
  if (!bound) {
    await steps.fail("FAILED_PERMANENT", "PROTECTED_CONTENT_UNAVAILABLE");
    return { status: "FAILED_PERMANENT" };
  }
  let dispatched = false;
  let result: { status: string };
  try {
    result = await steps.deliver(() => {
      dispatched = true;
    });
  } catch {
    return interrupted(dispatched, "PROTECTED_DELIVERY_INTERRUPTED");
  }
  await steps.finish(["ACCEPTED", "DELIVERED", "UNKNOWN"].includes(result.status));
  return result;
}

function selectAggregateFailure(
  outcomes: readonly ProviderFailureOutcome[],
): ProviderFailureOutcome {
  const fallback = outcomes[0];
  if (!fallback) {
    throw new Error("NOTIFICATION_PROVIDER_OUTCOME_MISSING");
  }
  return (
    outcomes.find((outcome) => outcome.status === "UNKNOWN") ??
    outcomes.find((outcome) => outcome.status === "DEAD") ??
    outcomes.find((outcome) => outcome.status === "FAILED_PERMANENT") ??
    fallback
  );
}

function toErrorCode(error: unknown): string {
  const value = error instanceof Error ? error.message : "DELIVERY_PREFLIGHT_FAILED";
  return value.replace(/[^A-Z0-9_:-]/gi, "_").slice(0, 128);
}
