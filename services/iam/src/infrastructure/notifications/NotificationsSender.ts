import type { Logger } from "@nestjs/common";
import type { Apps, Notifications } from "@zaytra/broker-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import type { ApplicationAuthDeliveryProfile } from "../../repositories/models/index.js";
import type { Repository } from "../../repositories/Repository.js";
import { NOTIFICATIONS_TRANSPORT_PROFILE } from "../../notifications/definitions.js";

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/** The project that sends realm messages of an active application through Notifications. */
export interface NotificationsSender {
  applicationId: string;
  organizationId: string;
  projectId: string;
}

/**
 * Resolves the sender from the realm delivery profile. A realm without a `notifications`
 * transport or with a sender identity that is not a project ID has no Notifications sender.
 */
export async function resolveNotificationsSender(
  repository: Repository,
  applicationId: string,
  resolvedProfile?: ApplicationAuthDeliveryProfile,
): Promise<NotificationsSender | null> {
  const [application] = await repository.application.getByKeys([{ id: applicationId }]);
  if (!application || application.status !== "active") {
    return null;
  }
  const profile =
    resolvedProfile ??
    (await repository.applicationAuthConfiguration.findDeliveryProfile(application.id));
  if (
    profile?.transportProfile !== NOTIFICATIONS_TRANSPORT_PROFILE ||
    !UUID_PATTERN.test(profile.senderIdentity)
  ) {
    return null;
  }
  const project = await repository.project.findIdentityById(
    {
      id: profile.senderIdentity,
      activeOnly: true,
      organizationId: application.organizationId,
    },
    "realmSender",
  );
  if (!project) {
    return null;
  }
  return {
    applicationId: application.id,
    organizationId: application.organizationId,
    projectId: project.id,
  };
}

export async function notificationChannelAvailable(
  broker: ServiceBroker,
  logger: Logger,
  projectId: string,
  channel: "EMAIL" | "SMS",
): Promise<boolean> {
  let routes: Apps.CapabilityRoute[];
  try {
    const result = await broker.call<Apps.ListCapabilityRoutesResult>("apps.listCapabilityRoutes", {
      projectId,
      capability: "notifications",
      operation: "getCapabilities",
    });
    routes = result.routes;
  } catch {
    logger.warn({ projectId }, "Notification provider route lookup failed");
    return false;
  }

  for (const route of routes) {
    try {
      const result = await broker.call<Apps.ExecuteCapabilityResult>("apps.executeCapability", {
        projectId,
        capability: "notifications",
        operation: "getCapabilities",
        installationId: route.installationId,
      });
      const capabilities = result.data as Notifications.NotificationProviderCapabilities;
      if (Array.isArray(capabilities?.channels) && capabilities.channels.includes(channel)) {
        return true;
      }
    } catch {
      // One unavailable provider must not hide another active provider.
      logger.warn(
        { projectId, installationId: route.installationId },
        "Notification provider capabilities lookup failed",
      );
    }
  }
  return false;
}
