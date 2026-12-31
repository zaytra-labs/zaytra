import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { Logger } from "@nestjs/common";
import type { Notifications } from "@zaytra/broker-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { ApplicationRealm } from "../../auth/AuthScope.js";
import type { Repository } from "../../repositories/Repository.js";
import type { DeliveryPurpose } from "../../services/AuthDeliveryPort.js";
import {
  IAM_NOTIFICATION_KEYS,
  NOTIFICATIONS_EMAIL_TEMPLATE_IDS,
} from "../../notifications/definitions.js";
import { notificationChannelAvailable, resolveNotificationsSender } from "./NotificationsSender.js";

export function notificationKey(purpose: DeliveryPurpose) {
  switch (purpose) {
    case "change":
    case "verify":
      return IAM_NOTIFICATION_KEYS.emailVerification;
    case "recovery":
      return IAM_NOTIFICATION_KEYS.passwordReset;
    case "email_otp":
    case "phone_otp":
      return IAM_NOTIFICATION_KEYS.loginCode;
  }
}

/** Application messages are always subject to project and installation routing. */
export class ApplicationDeliveryAdapter {
  private readonly logger = new Logger(ApplicationDeliveryAdapter.name);
  constructor(
    private readonly broker: ServiceBroker,
    private readonly repository: () => Repository,
  ) {}

  async sender(realm: ApplicationRealm) {
    const repository = this.repository();
    const profile = await repository.applicationAuthConfiguration.findDeliveryProfile(
      realm.applicationId,
    );
    if (
      !profile ||
      profile.realmId !== realm.id ||
      Object.entries(NOTIFICATIONS_EMAIL_TEMPLATE_IDS).some(
        ([field, id]) => profile[field as keyof typeof NOTIFICATIONS_EMAIL_TEMPLATE_IDS] !== id,
      )
    ) {
      return null;
    }
    const sender = await resolveNotificationsSender(repository, realm.applicationId, profile);
    return sender &&
      realm.organizationId === sender.organizationId &&
      sender.projectId === profile.senderIdentity.toLowerCase()
      ? sender
      : null;
  }

  async available(realm: ApplicationRealm, channel: "email" | "sms") {
    const sender = await this.sender(realm);
    return (
      !!sender &&
      notificationChannelAvailable(
        this.broker,
        this.logger,
        sender.projectId,
        channel === "email" ? "EMAIL" : "SMS",
      )
    );
  }

  async send(
    realm: ApplicationRealm,
    message: {
      reference: string;
      projectId: string;
      recipient: string;
      locale: string;
      purpose: DeliveryPurpose;
      expiresAt: string;
    },
  ) {
    const sender = await this.sender(realm);
    if (!sender || sender.projectId !== message.projectId) {
      return false;
    }
    const { projectId, organizationId, applicationId } = sender;
    const { reference, purpose, recipient, locale, expiresAt } = message;
    const sms = purpose === "phone_otp";
    const channel = sms ? "SMS" : "EMAIL";
    if (!(await notificationChannelAvailable(this.broker, this.logger, projectId, channel))) {
      throw new Error("Notification channel unavailable");
    }
    if (expiresAt <= fromEpochMilliseconds(Date.now())) {
      return false;
    }
    const result = await this.broker.call<
      Notifications.EnqueueNotificationResult,
      Notifications.EnqueueNotificationParams
    >("notifications.enqueue", {
      projectId,
      organizationId,
      key: notificationKey(purpose),
      locale,
      channels: [channel],
      recipients: [sms ? { phone: recipient } : { email: recipient }],
      data: {
        application: { id: applicationId },
        authentication: {
          reference:
            sms || purpose === "email_otp" ? reference : "https://delivery.invalid/" + reference,
        },
      },
      protectedContent: {
        realmId: realm.id,
        applicationId,
        reference,
        purpose,
        expiresAt,
      },
      idempotencyKey: reference,
      subject: { type: "applicationAuth", id: applicationId },
    });
    if (!result.accepted) {
      throw new Error("Notification delivery unavailable");
    }
    return true;
  }
}
