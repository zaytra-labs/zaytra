import { Logger } from "@nestjs/common";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { Repository } from "../../repositories/Repository.js";
import type { ApplicationAuthSmsProviderAvailabilityPort } from "../../services/ApplicationAuthSmsProviderAvailabilityPort.js";
import { notificationChannelAvailable, resolveNotificationsSender } from "./NotificationsSender.js";

export class NotificationsApplicationAuthSmsProviderAvailability implements ApplicationAuthSmsProviderAvailabilityPort {
  private readonly logger = new Logger(NotificationsApplicationAuthSmsProviderAvailability.name);

  constructor(
    private readonly broker: ServiceBroker,
    private readonly repository: Repository,
  ) {}

  async isConfiguredForApplication(applicationId: string): Promise<boolean> {
    const sender = await resolveNotificationsSender(this.repository, applicationId);
    return sender
      ? notificationChannelAvailable(this.broker, this.logger, sender.projectId, "SMS")
      : false;
  }
}
