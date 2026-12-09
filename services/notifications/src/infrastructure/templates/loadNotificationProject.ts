import { ProjectProfileActions, type Project } from "@zaytra/broker-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import {
  NotificationProjectUnavailableError,
  toProjectEnvelope,
  type ProjectEnvelope,
} from "./ProjectEnvelope.js";

/**
 * The `project` envelope of the project's notifications, from its current profile. A project that
 * cannot send notifications fails with `NotificationProjectUnavailableError`, which a retry does not
 * change; only the broker call itself fails transiently.
 */
export async function loadNotificationProject(
  broker: ServiceBroker,
  projectId: string,
  organizationId: string,
): Promise<ProjectEnvelope> {
  const { profile } = await broker.call<
    Project.GetProjectProfileResult,
    Project.GetProjectProfileParams
  >(ProjectProfileActions.getProjectProfile, { projectId });
  if (!profile) {
    throw new NotificationProjectUnavailableError("NOTIFICATION_PROJECT_NOT_FOUND");
  }
  if (profile.organizationId !== organizationId) {
    throw new NotificationProjectUnavailableError("NOTIFICATION_PROJECT_OUTSIDE_ORGANIZATION");
  }
  return toProjectEnvelope(profile);
}
