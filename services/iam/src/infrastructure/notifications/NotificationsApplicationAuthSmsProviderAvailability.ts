import { Logger } from "@nestjs/common";
import type { Apps, Notifications } from "@zaytra/broker-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { Repository } from "../../repositories/Repository.js";
import type { ApplicationAuthSmsProviderAvailabilityPort } from "../../services/ApplicationAuthSmsProviderAvailabilityPort.js";
import { resolveNotificationsSender } from "./NotificationsSender.js";

export class NotificationsApplicationAuthSmsProviderAvailability implements ApplicationAuthSmsProviderAvailabilityPort {
  private readonly logger = new Logger(NotificationsApplicationAuthSmsProviderAvailability.name);

  constructor(
    private readonly broker: ServiceBroker,
    private readonly repository: Repository,
  ) {}

  async isConfiguredForApplication(applicationId: string): Promise<boolean> {
    const sender = await resolveNotificationsSender(this.repository, applicationId);
    return sender ? this.isConfiguredForProject(sender.projectId) : false;
  }

  private async isConfiguredForProject(projectId: string): Promise<boolean> {
    let routes: Apps.CapabilityRoute[];
    try {
      const result = await this.broker.call<Apps.ListCapabilityRoutesResult>(
        "apps.listCapabilityRoutes",
        {
          projectId,
          capability: "notifications",
          operation: "getCapabilities",
        },
      );
      routes = result.routes;
    } catch (error) {
      this.logger.warn({ error, projectId }, "Notification provider route lookup failed");
      return false;
    }

    for (const route of routes) {
      try {
        const result = await this.broker.call<Apps.ExecuteCapabilityResult>(
          "apps.executeCapability",
          {
            projectId,
            capability: "notifications",
            operation: "getCapabilities",
            installationId: route.installationId,
          },
        );
        const capabilities = result.data as Notifications.NotificationProviderCapabilities;
        if (Array.isArray(capabilities?.channels) && capabilities.channels.includes("SMS")) {
          return true;
        }
      } catch (error) {
        // One unavailable provider must not hide another active SMS provider.
        this.logger.warn(
          { error, projectId, installationId: route.installationId },
          "Notification provider capabilities lookup failed",
        );
      }
    }
    return false;
  }
}
