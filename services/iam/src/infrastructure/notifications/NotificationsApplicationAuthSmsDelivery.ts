import { Logger } from "@nestjs/common";
import type { Notifications } from "@zaytra/broker-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { IAM_NOTIFICATION_KEYS } from "../../notifications/definitions.js";
import type { Repository } from "../../repositories/Repository.js";
import type {
  ApplicationAuthSmsDeliveryPort,
  ApplicationAuthSmsDeliveryRequest,
  ApplicationAuthSmsDeliveryResult,
} from "../../services/ApplicationAuthSmsDeliveryPort.js";
import { resolveNotificationsSender } from "./NotificationsSender.js";

/** Sends realm sign-in codes by SMS through the IAM login code notification definition. */
export class NotificationsApplicationAuthSmsDelivery implements ApplicationAuthSmsDeliveryPort {
  private readonly logger = new Logger(NotificationsApplicationAuthSmsDelivery.name);

  constructor(
    private readonly broker: ServiceBroker,
    private readonly repository: Repository,
  ) {}

  async enqueue(
    request: ApplicationAuthSmsDeliveryRequest,
  ): Promise<ApplicationAuthSmsDeliveryResult> {
    const sender = await resolveNotificationsSender(this.repository, request.applicationId);
    if (!sender) {
      return { accepted: false, retryable: false };
    }
    try {
      const result = await this.broker.call<
        Notifications.EnqueueNotificationResult,
        Notifications.EnqueueNotificationParams
      >("notifications.enqueue", {
        key: IAM_NOTIFICATION_KEYS.loginCode,
        projectId: sender.projectId,
        organizationId: sender.organizationId,
        recipients: [{ phone: request.recipient }],
        data: {
          application: { id: sender.applicationId },
          authentication: { otp: request.otp },
        },
        idempotencyKey: request.idempotencyKey,
        subject: { type: "applicationAuth", id: sender.applicationId },
        channels: ["SMS"],
      });
      return { accepted: result.accepted, messageId: result.workflowId };
    } catch (error) {
      this.logger.warn(
        { error, applicationId: request.applicationId },
        "Application auth SMS delivery enqueue failed",
      );
      return { accepted: false, retryable: true };
    }
  }
}
