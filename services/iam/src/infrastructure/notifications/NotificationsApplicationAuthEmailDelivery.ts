import { Logger } from "@nestjs/common";
import type { Notifications } from "@zaytra/broker-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { Repository } from "../../repositories/Repository.js";
import {
  IAM_NOTIFICATION_KEYS,
  NOTIFICATIONS_TRANSPORT_PROFILE,
  type IamNotificationKey,
} from "../../notifications/definitions.js";
import type {
  ApplicationAuthEmailDeliveryPort,
  ApplicationAuthEmailDeliveryRequest,
  ApplicationAuthEmailDeliveryResult,
} from "../../services/ApplicationAuthEmailDeliveryPort.js";
import { resolveNotificationsSender } from "./NotificationsSender.js";

/** Sends realm email through the notification definitions IAM contributes. */
export class NotificationsApplicationAuthEmailDelivery implements ApplicationAuthEmailDeliveryPort {
  private readonly logger = new Logger(NotificationsApplicationAuthEmailDelivery.name);

  constructor(
    private readonly broker: ServiceBroker,
    private readonly repository: Repository,
  ) {}

  async enqueue(
    request: ApplicationAuthEmailDeliveryRequest,
  ): Promise<ApplicationAuthEmailDeliveryResult> {
    const key = notificationKey(request.purpose);
    if (
      request.deliveryProfileId !== NOTIFICATIONS_TRANSPORT_PROFILE ||
      request.templateId !== key
    ) {
      return { accepted: false, retryable: false };
    }
    const sender = await resolveNotificationsSender(this.repository, request.applicationId);
    if (!sender) {
      return { accepted: false, retryable: false };
    }

    try {
      const result = await this.broker.call<
        Notifications.EnqueueNotificationResult,
        Notifications.EnqueueNotificationParams
      >("notifications.enqueue", {
        key,
        projectId: sender.projectId,
        organizationId: sender.organizationId,
        recipients: [{ email: request.recipient }],
        data: {
          application: { id: sender.applicationId },
          authentication: request.payload,
        },
        idempotencyKey: request.idempotencyKey,
        subject: { type: "applicationAuth", id: sender.applicationId },
        channels: ["EMAIL"],
      });
      return {
        accepted: result.accepted,
        messageId: result.workflowId,
      };
    } catch (error) {
      this.logger.warn(
        { error, applicationId: request.applicationId },
        "Application auth email delivery enqueue failed",
      );
      return { accepted: false, retryable: true };
    }
  }
}

function notificationKey(
  purpose: ApplicationAuthEmailDeliveryRequest["purpose"],
): IamNotificationKey {
  switch (purpose) {
    case "email_verification_link":
      return IAM_NOTIFICATION_KEYS.emailVerification;
    case "email_otp_sign_in":
      return IAM_NOTIFICATION_KEYS.loginCode;
    case "password_reset_link":
      return IAM_NOTIFICATION_KEYS.passwordReset;
  }
}
