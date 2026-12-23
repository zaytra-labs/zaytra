import { calculateSmsSegments } from "../../infrastructure/templates/SmsSegmentCalculator.js";
import type {
  EmailDeliveryInput,
  NotificationDeliveryInput,
  NotificationDeliveryReceipt,
  SmsDeliveryInput,
} from "@zaytra/broker-contracts";
import { BaseScript, Transactional } from "../../kernel/BaseScript.js";
import type { OpenProviderAttempt } from "../../repositories/deliveries/DeliveryRepository.js";

export type DeliveryExecutionParams =
  | { operation: "claimAndRender"; deliveryId: string }
  | {
      operation: "createAttempt";
      deliveryId: string;
      workflowId: string;
      providerCode?: string;
      providerSlotId?: string;
    }
  | {
      operation: "recordAttemptSuccess";
      attemptId: string;
      receipt: NotificationDeliveryReceipt & {
        state: "ACCEPTED" | "DELIVERED";
      };
    }
  | {
      operation: "recordAttemptFailure";
      attemptId: string;
      errorKind: string;
      errorCode?: string;
      providerMessageId?: string;
      diagnostics?: Record<string, unknown>;
      retry?: {
        nextAttemptAt: string;
      };
    }
  | {
      operation: "resumeProviderRetry";
      attemptId: string;
    }
  | {
      operation: "finalizeSuccess";
      deliveryId: string;
      state: "ACCEPTED" | "DELIVERED";
      providerCode?: string;
      providerSlotId?: string;
      providerMessageId?: string;
    }
  | {
      operation: "finalizeFailure";
      deliveryId: string;
      status: "UNKNOWN" | "FAILED_PERMANENT" | "DEAD" | "BLOCKED_NO_PROVIDER";
      errorKind: string;
      errorCode?: string;
      providerCode?: string;
      providerSlotId?: string;
      providerMessageId?: string;
    }
  | {
      operation: "recordPreflightFailure";
      deliveryId: string;
      errorKind: string;
      errorCode: string;
    };

export type DeliveryExecutionResult =
  | { claimed: false }
  | {
      claimed: true;
      channel: NotificationDeliveryInput["channel"];
      input: NotificationDeliveryInput;
    }
  | { attemptId: string; attemptNumber: number }
  /** The (delivery, installation) pair already has an open attempt; no new one was created. */
  | { existingAttempt: OpenProviderAttempt }
  | { success: boolean };

export class DeliveryExecutionScript extends BaseScript<
  DeliveryExecutionParams,
  DeliveryExecutionResult
> {
  @Transactional()
  protected async execute(params: DeliveryExecutionParams): Promise<DeliveryExecutionResult> {
    switch (params.operation) {
      case "claimAndRender":
        return this.claimAndRender(params.deliveryId);
      case "createAttempt": {
        const result = await this.repository.deliveries.createAttempt(params);
        return result.kind === "existing"
          ? { existingAttempt: result.attempt }
          : { attemptId: result.id, attemptNumber: result.attemptNumber };
      }
      case "recordAttemptSuccess":
        await this.repository.deliveries.recordAttemptSuccess({
          attemptId: params.attemptId,
          state: params.receipt.state === "DELIVERED" ? "DELIVERED" : "ACCEPTED",
          providerMessageId: params.receipt.providerMessageId,
          responseCode: params.receipt.responseCode,
        });
        return { success: true };
      case "recordAttemptFailure":
        await this.repository.deliveries.recordAttemptFailure(params);
        return { success: true };
      case "resumeProviderRetry":
        await this.repository.deliveries.resumeProviderRetry(params.attemptId);
        return { success: true };
      case "finalizeSuccess":
        await this.repository.deliveries.finalizeSuccess(params);
        return { success: true };
      case "finalizeFailure":
        await this.repository.deliveries.finalizeFailure(params);
        return { success: true };
      case "recordPreflightFailure":
        await this.repository.deliveries.recordPreflightFailure(params);
        return { success: true };
    }
  }

  private async claimAndRender(deliveryId: string): Promise<DeliveryExecutionResult> {
    const bundle = await this.repository.deliveries.claim(deliveryId);
    if (!bundle) {
      return { claimed: false };
    }
    const channel = bundle.delivery.channel;
    const notificationKey = bundle.occurrence.definitionKey;
    // The stored delivery locale can already reflect the recipient or a previous render.
    const rendered = await this.renderer.render({
      key: notificationKey,
      channel,
      data: bundle.data,
      recipientLocale: bundle.recipient.locale ?? undefined,
      eventLocale: this.context.locale,
    });
    await this.recordRendered(bundle, rendered);

    const base = {
      deliveryId,
      idempotencyKey: bundle.delivery.idempotencyKey,
      projectId: bundle.delivery.projectId,
      notificationKey,
      correlationId: bundle.occurrence.correlationId,
      metadata: {
        eventId: bundle.occurrence.sourceEventId ?? undefined,
        locale: rendered.locale,
      },
    };

    if (channel === "EMAIL") {
      if (!bundle.recipient.email) {
        throw new Error("RECIPIENT_EMAIL_MISSING");
      }
      const channelSetting = await this.repository.settings.getChannelSetting(
        base.notificationKey,
        "EMAIL",
      );
      const input: EmailDeliveryInput = {
        ...base,
        channel,
        to: [
          {
            email: bundle.recipient.email,
            name: bundle.recipient.displayName ?? undefined,
          },
        ],
        subject: rendered.subject ?? "",
        html: rendered.html,
        text: rendered.text,
        from: channelSetting?.senderEmail
          ? {
              email: channelSetting.senderEmail,
              name: channelSetting?.senderName ?? this.context.project.displayName ?? undefined,
            }
          : undefined,
        replyTo: channelSetting?.replyTo ?? undefined,
      };
      return { claimed: true, channel, input };
    }
    if (channel === "SMS") {
      if (!bundle.recipient.phone || !rendered.sms) {
        throw new Error("RECIPIENT_PHONE_MISSING");
      }
      const reference = (bundle.data.authentication as { reference?: string } | undefined)
        ?.reference;
      const stats =
        notificationKey === "iam.auth.login_code" && reference
          ? calculateSmsSegments(rendered.text.replaceAll(reference, "000000"))
          : rendered.sms;
      const input: SmsDeliveryInput = {
        ...base,
        channel,
        to: bundle.recipient.phone,
        text: rendered.text,
        encoding: stats.encoding,
        segmentCount: stats.segmentCount,
      };
      return { claimed: true, channel, input };
    }
    throw new Error(`CHANNEL_NOT_SUPPORTED:${channel}`);
  }

  private async recordRendered(
    bundle: NonNullable<Awaited<ReturnType<typeof this.repository.deliveries.getBundle>>>,
    rendered: {
      subject?: string;
      html?: string;
      text: string;
      locale: string;
      contentHash: string;
      templateRevisionId?: string;
      templateRevision?: number;
      templateSourceVersion?: string;
    },
  ): Promise<void> {
    await this.repository.deliveries.recordRendered({
      deliveryId: bundle.delivery.id,
      contentHash: rendered.contentHash,
      renderedContent: {
        subject: rendered.subject,
        html: rendered.html,
        text: rendered.text,
      },
      templateRevisionId: rendered.templateRevisionId,
      templateSourceVersion: rendered.templateSourceVersion,
      locale: rendered.locale,
    });
  }

  protected handleError(error: unknown): never {
    throw error;
  }
}
