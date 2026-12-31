import { instant, fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { Injectable } from "@nestjs/common";
import { AppsCapabilityErrorCodes, type Apps, type Notifications } from "@zaytra/broker-contracts";
import {
  BrokerWorkflows,
  DBOS,
  InjectBroker,
  ServiceBroker,
  Workflow,
  WorkflowStep,
  SideEffectStep,
} from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import type { OpenProviderAttempt } from "../repositories/deliveries/DeliveryRepository.js";
import {
  DeliveryExecutionScript,
  type DeliveryExecutionParams,
  type DeliveryExecutionResult,
} from "../scripts/index.js";
import type { DeliveryWorkflowInput } from "./types.js";

const RETRY_DELAYS_MS: Record<Notifications.NotificationChannel, number[]> = {
  EMAIL: [60_000, 300_000, 1_800_000, 7_200_000],
  SMS: [60_000, 600_000, 3_600_000],
};

export type ProviderOutcome =
  | {
      status: "ACCEPTED" | "DELIVERED";
      providerCode: string;
      providerSlotId: string;
      providerMessageId?: string;
    }
  | {
      status: "UNSUPPORTED";
      providerCode: string;
      providerSlotId: string;
    }
  | {
      status: "UNKNOWN" | "FAILED_PERMANENT" | "DEAD" | "BLOCKED_NO_PROVIDER";
      errorKind: string;
      errorCode: string;
      providerCode: string;
      providerSlotId: string;
      providerMessageId?: string;
    };

export interface NotificationProviderDeliveryInput {
  orderingKey: string;
  delivery: DeliveryWorkflowInput;
  claimed: Extract<DeliveryExecutionResult, { claimed: true }>;
  route: Apps.CapabilityRoute;
}

@Injectable()
export class NotificationProviderDeliveryWorkflow extends BrokerWorkflows {
  constructor(@InjectBroker("notifications") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  @Workflow("deliverProvider", { idempotencyStrategy: "workflow" })
  async run(input: NotificationProviderDeliveryInput): Promise<ProviderOutcome> {
    const { claimed, delivery, route } = input;
    if (input.orderingKey !== JSON.stringify([delivery.deliveryId, route.installationId])) {
      throw new Error("Invalid notification provider delivery ordering key");
    }
    const protectedContent = claimed.input.metadata.protectedContent;
    const delays = protectedContent ? [5000, 30000, 60000] : RETRY_DELAYS_MS[claimed.channel];
    // One key for every attempt of the pair: a provider that supports idempotent sends does not
    // send the message twice even when the send step runs again.
    const providerDelivery: Notifications.NotificationDeliveryInput = {
      ...claimed.input,
      idempotencyKey: providerIdempotencyKey(delivery.deliveryId, route.installationId),
    };
    let providerAttemptNumber = 0;

    while (true) {
      providerAttemptNumber += 1;
      const attempt = await this.stepScript(delivery, {
        operation: "createAttempt",
        deliveryId: delivery.deliveryId,
        workflowId:
          DBOS.workflowID ??
          `notifications.deliverProvider:${delivery.deliveryId}:${route.installationId}`,
        providerCode: route.appCode,
        providerSlotId: route.installationId,
      });
      // The DBOS history of a finished deliverProvider is removed, and a recovered deliver starts it
      // again: the outcome comes from the domain attempt, the message is not sent again.
      if ("existingAttempt" in attempt) {
        return existingAttemptOutcome(attempt.existingAttempt, route);
      }
      if (!("attemptId" in attempt)) {
        throw new Error("NOTIFICATION_ATTEMPT_NOT_CREATED");
      }

      try {
        const execution = await this.stepDeliver({
          projectId: delivery.projectId,
          delivery: providerDelivery,
          route,
        });
        const receipt = execution.receipt;
        if (receipt.state === "UNSUPPORTED") {
          await this.stepScript(delivery, {
            operation: "recordAttemptFailure",
            attemptId: attempt.attemptId,
            errorKind: "CONFIGURATION",
            errorCode: receipt.responseCode ?? "PROVIDER_CHANNEL_UNSUPPORTED",
          });
          return {
            status: "UNSUPPORTED",
            providerCode: execution.providerCode,
            providerSlotId: execution.installationId,
          };
        }
        if (receipt.state === "ACCEPTED" || receipt.state === "DELIVERED") {
          await this.stepScript(delivery, {
            operation: "recordAttemptSuccess",
            attemptId: attempt.attemptId,
            receipt: {
              ...receipt,
              state: receipt.state,
            },
          });
          return {
            status: receipt.state,
            providerCode: execution.providerCode,
            providerSlotId: execution.installationId,
            providerMessageId: receipt.providerMessageId,
          };
        }
        if (receipt.state === "UNKNOWN") {
          await this.stepScript(delivery, {
            operation: "recordAttemptFailure",
            attemptId: attempt.attemptId,
            errorKind: "UNKNOWN",
            errorCode: receipt.responseCode ?? "PROVIDER_RESULT_UNKNOWN",
            providerMessageId: receipt.providerMessageId,
          });
          return {
            status: "UNKNOWN",
            errorKind: "UNKNOWN",
            errorCode: receipt.responseCode ?? "PROVIDER_RESULT_UNKNOWN",
            providerCode: execution.providerCode,
            providerSlotId: execution.installationId,
            providerMessageId: receipt.providerMessageId,
          };
        }
        await this.stepScript(delivery, {
          operation: "recordAttemptFailure",
          attemptId: attempt.attemptId,
          errorKind: "PERMANENT",
          errorCode: receipt.responseCode ?? "PROVIDER_REJECTED",
        });
        return {
          status: "FAILED_PERMANENT",
          errorKind: "PERMANENT",
          errorCode: receipt.responseCode ?? "PROVIDER_REJECTED",
          providerCode: execution.providerCode,
          providerSlotId: execution.installationId,
          providerMessageId: receipt.providerMessageId,
        };
      } catch (error) {
        const failure = classifyProviderError(error);
        if (failure.unknown) {
          await this.recordProviderFailure(delivery, {
            attemptId: attempt.attemptId,
            route,
            providerAttemptNumber,
            failure,
            retryScheduled: false,
          });
          return {
            status: "UNKNOWN",
            errorKind: "UNKNOWN",
            errorCode: failure.code,
            providerCode: route.appCode,
            providerSlotId: route.installationId,
          };
        }

        const delay =
          failure.retryAfterMs ?? delays[Math.min(providerAttemptNumber - 1, delays.length - 1)];
        const retryable = failure.retryable && providerAttemptNumber <= delays.length;
        const next = retryable ? (await DBOS.now()) + delay : 0;
        const retryScheduled =
          retryable &&
          (!protectedContent || fromEpochMilliseconds(next) < instant(protectedContent.expiresAt));
        const nextAttemptAt = retryScheduled ? fromEpochMilliseconds(next) : undefined;
        await this.recordProviderFailure(delivery, {
          attemptId: attempt.attemptId,
          route,
          providerAttemptNumber,
          failure,
          retryScheduled,
          ...(nextAttemptAt ? { nextAttemptAt } : {}),
        });

        if (!retryScheduled) {
          const terminal = failure.blocked ? "BLOCKED_NO_PROVIDER" : "FAILED_PERMANENT";
          return {
            status: failure.retryable ? "DEAD" : terminal,
            errorKind: failure.kind,
            errorCode: failure.code,
            providerCode: route.appCode,
            providerSlotId: route.installationId,
          };
        }
        await DBOS.sleep(delay);
        await this.stepScript(delivery, {
          operation: "resumeProviderRetry",
          attemptId: attempt.attemptId,
        });
      }
    }
  }

  private recordProviderFailure(
    delivery: DeliveryWorkflowInput,
    input: {
      attemptId: string;
      route: Apps.CapabilityRoute;
      providerAttemptNumber: number;
      failure: ProviderFailure;
      retryScheduled: boolean;
      nextAttemptAt?: string;
    },
  ): Promise<DeliveryExecutionResult> {
    return this.stepScript(delivery, {
      operation: "recordAttemptFailure",
      attemptId: input.attemptId,
      errorKind: input.failure.unknown ? "UNKNOWN" : input.failure.kind,
      errorCode: input.failure.code,
      diagnostics: {
        ...input.failure.diagnostics,
        appCode: input.route.appCode,
        installationId: input.route.installationId,
        providerAttemptNumber: input.providerAttemptNumber,
        retryScheduled: input.retryScheduled,
      },
      ...(input.nextAttemptAt ? { retry: { nextAttemptAt: input.nextAttemptAt } } : {}),
    });
  }

  @WorkflowStep({ retriesAllowed: false })
  private stepScript(
    context: DeliveryWorkflowInput,
    params: DeliveryExecutionParams,
  ): Promise<DeliveryExecutionResult> {
    return this.kernel.runScript(DeliveryExecutionScript, params, context);
  }

  @SideEffectStep({ retriesAllowed: false })
  private async stepDeliver(input: {
    projectId: string;
    delivery: Notifications.NotificationDeliveryInput;
    route: Apps.CapabilityRoute;
  }): Promise<{
    providerCode: string;
    installationId: string;
    receipt: Notifications.NotificationDeliveryReceipt;
  }> {
    return deliverToProvider(this.broker, input);
  }
}

/** Keep provider diagnostics outside DBOS even when a transport echoes the body. */
export async function deliverToProvider(
  broker: Pick<ServiceBroker, "call">,
  input: {
    projectId: string;
    delivery: Notifications.NotificationDeliveryInput;
    route: Apps.CapabilityRoute;
  },
): Promise<{
  providerCode: string;
  installationId: string;
  receipt: Notifications.NotificationDeliveryReceipt;
}> {
  const protectedContent = input.delivery.metadata.protectedContent;
  try {
    if (
      protectedContent &&
      !(instant(protectedContent.expiresAt) > fromEpochMilliseconds(Date.now()))
    ) {
      throw new Error("Protected notification expired");
    }
    const result = await broker.call<Apps.ExecuteCapabilityResult>("apps.executeCapability", {
      projectId: input.projectId,
      capability: "notifications",
      operation: "deliver",
      installationId: input.route.installationId,
      input: input.delivery,
      correlationId: input.delivery.idempotencyKey,
    } satisfies Apps.ExecuteCapabilityParams);
    const receipt = result.data as Notifications.NotificationDeliveryReceipt;
    if (!protectedContent) {
      return { providerCode: result.appCode, installationId: result.installationId, receipt };
    }
    // Neither provider metadata nor free-form diagnostics are durable for protected messages.
    const state = ["ACCEPTED", "DELIVERED", "UNKNOWN", "UNSUPPORTED", "REJECTED"].includes(
      receipt?.state,
    )
      ? receipt.state
      : "UNKNOWN";
    return {
      providerCode: input.route.appCode,
      installationId: input.route.installationId,
      receipt: { state, providerCode: input.route.appCode },
    };
  } catch (error) {
    if (!protectedContent) {
      throw error;
    }
    const failure = classifyProviderError(error);
    const retryKind = failure.retryable ? "TEMPORARY" : "PERMANENT";
    const kind = failure.unknown ? "UNKNOWN" : retryKind;
    throw Object.assign(new Error("PROTECTED_NOTIFICATION_FAILED"), {
      code: "PROTECTED_NOTIFICATION_FAILED",
      details: { kind, safeToRetry: kind === "TEMPORARY" },
    });
  }
}

/** Deterministic send key: one delivery through one provider installation. */
export function providerIdempotencyKey(deliveryId: string, installationId: string): string {
  return `${deliveryId}:${installationId}`;
}

/** The outcome of a pair that already has an open attempt; nothing is sent again. */
export function existingAttemptOutcome(
  attempt: OpenProviderAttempt,
  route: Apps.CapabilityRoute,
): ProviderOutcome {
  const providerCode = attempt.providerCode ?? route.appCode;
  if (attempt.status === "ACCEPTED" || attempt.status === "DELIVERED") {
    return {
      status: attempt.status,
      providerCode,
      providerSlotId: route.installationId,
      providerMessageId: attempt.providerMessageId,
    };
  }
  // UNKNOWN: the provider may have accepted the message. STARTED of another run: a send is running
  // now or its outcome was lost. Either way a new send could duplicate the message.
  return {
    status: "UNKNOWN",
    errorKind: "UNKNOWN",
    errorCode:
      attempt.status === "STARTED"
        ? "PROVIDER_ATTEMPT_IN_PROGRESS"
        : (attempt.errorCode ?? "PROVIDER_RESULT_UNKNOWN"),
    providerCode,
    providerSlotId: route.installationId,
    providerMessageId: attempt.providerMessageId,
  };
}

interface ProviderFailure {
  kind: string;
  code: string;
  retryable: boolean;
  blocked: boolean;
  unknown: boolean;
  retryAfterMs?: number;
  diagnostics: Record<string, unknown>;
}

function providerErrorKind(code: unknown) {
  switch (code) {
    case "RATE_LIMIT":
      return "RATE_LIMIT";
    case "TIMEOUT":
    case "STEP_TIMEOUT":
    case "BROKER_INTERNAL_ERROR":
    case "BROKER_DEADLINE_EXCEEDED":
    case "BROKER_INVALID_RESPONSE":
    case "BROKER_HTTP_ERROR":
      return "UNKNOWN";
    case "CIRCUIT_OPEN":
      return "TEMPORARY";
    default:
      return "CONFIGURATION";
  }
}

export function classifyProviderError(error: unknown): ProviderFailure {
  const value = error && typeof error === "object" ? (error as Record<string, unknown>) : {};
  const details =
    value.details && typeof value.details === "object"
      ? (value.details as Record<string, unknown>)
      : {};
  const code = typeof value.code === "string" ? value.code : "PROVIDER_EXECUTION_FAILED";
  const transport = code === "BROKER_TRANSPORT_ERROR" || code === "BROKER_UNAVAILABLE";
  const outcome = value.outcome ?? details.outcome;
  let kind = typeof details.kind === "string" ? details.kind : providerErrorKind(code);
  if (transport) {
    // Missing outcome on the wire is ambiguous. A second call may duplicate a send.
    kind = outcome === "not-applied" ? "TEMPORARY" : "UNKNOWN";
  }
  if (details.acceptedByProvider === true || providerErrorKind(code) === "UNKNOWN") {
    kind = "UNKNOWN";
  }
  const unknown = kind === "UNKNOWN";
  return {
    kind,
    code,
    retryable:
      !unknown && (details.safeToRetry === true || kind === "RATE_LIMIT" || kind === "TEMPORARY"),
    blocked:
      kind === "CONFIGURATION" &&
      (code === AppsCapabilityErrorCodes.routeUnavailable ||
        code === AppsCapabilityErrorCodes.operationUndeclared ||
        (typeof value.message === "string" && value.message.includes("No active provider"))),
    unknown,
    retryAfterMs: typeof details.retryAfterMs === "number" ? details.retryAfterMs : undefined,
    diagnostics: {
      code,
      kind,
      appCode: value.appCode,
      operation: value.operation,
    },
  };
}
