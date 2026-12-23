import type { IAM } from "@zaytra/broker-contracts";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { NotificationProjectUnavailableError, toProjectEnvelope } from "./ProjectEnvelope.js";

/** Transport failures propagate for retry. An unavailable tenant is terminal. */
export async function readNotificationProject(
  broker: ServiceBroker,
  projectId: string,
  organizationId: string,
  options: Pick<IAM.GetProjectByIdParams, "activeOnly"> & {
    notificationPurpose?: "realmSender" | "continuation";
  } = {},
) {
  const { project } = await broker.call<IAM.ProjectLookupResult, IAM.GetProjectByIdParams>(
    "iam.getProjectById",
    { ...options, id: projectId, organizationId },
  );
  if (!project || project.id !== projectId) {
    throw new NotificationProjectUnavailableError("NOTIFICATION_PROJECT_NOT_FOUND");
  }
  if (project.organizationId !== organizationId) {
    throw new NotificationProjectUnavailableError("NOTIFICATION_PROJECT_OUTSIDE_ORGANIZATION");
  }
  return project;
}

export async function loadNotificationProject(
  broker: ServiceBroker,
  projectId: string,
  organizationId: string,
  admitted = false,
) {
  return toProjectEnvelope(
    await readNotificationProject(broker, projectId, organizationId, {
      activeOnly: true,
      ...(admitted ? { notificationPurpose: "continuation" as const } : {}),
    }),
  );
}
