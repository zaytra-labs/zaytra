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
): Promise<NotificationsSender | null> {
  const [application] = await repository.application.getByKeys([{ id: applicationId }]);
  if (!application || application.status !== "active") {
    return null;
  }
  const profile = await repository.applicationAuthConfiguration.findDeliveryProfile(application.id);
  if (
    profile?.transportProfile !== NOTIFICATIONS_TRANSPORT_PROFILE ||
    !UUID_PATTERN.test(profile.senderIdentity)
  ) {
    return null;
  }
  return {
    applicationId: application.id,
    organizationId: application.organizationId,
    projectId: profile.senderIdentity,
  };
}
