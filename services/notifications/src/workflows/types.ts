import type {
  Notifications,
  NotificationChannel,
  NotificationDefinitionKey,
  NotificationPurpose,
  NotificationRecipientSnapshot,
} from "@zaytra/broker-contracts";
import type { DomainEvent, EventHandlerDelivery } from "@zaytra/event-contracts";
import type { ScheduledTaskRun } from "@zaytra/service-runtime";

export interface NotificationSnapshotPayload {
  projectId: string;
  locale?: string;
  recipients?: readonly NotificationRecipientSnapshot[];
  data: Record<string, unknown>;
}

export type NotificationSourceEvent = DomainEvent<
  string,
  Record<string, unknown> & { notification: NotificationSnapshotPayload }
> & { context: { organizationId: string } };

export interface IngestEventWorkflowInput {
  event: NotificationSourceEvent;
  delivery: EventHandlerDelivery;
  registryVersion: string;
}

export interface EnqueueWorkflowInput {
  protectedContent?: Notifications.ProtectedNotificationContent;
  projectId: string;
  organizationId: string;
  key: NotificationDefinitionKey;
  recipients?: readonly NotificationRecipientSnapshot[];
  locale?: string;
  /**
   * Domain data without `project`; null only for a test, which renders the definition's sample
   * data.
   */
  data: Record<string, unknown> | null;
  idempotencyKey: string;
  subject: { type: string; id: string };
  correlationId: string;
  sourceService: string;
  purpose?: NotificationPurpose;
  forcedChannels?: readonly NotificationChannel[];
}

export interface MaterializationWorkflowResult {
  occurrenceIds: string[];
  deliveryIds: string[];
  skipped: Array<{
    key: NotificationDefinitionKey;
    reason: "DISABLED" | "NO_RECIPIENT" | "INVALID_DATA";
  }>;
}

export interface DeliveryWorkflowInput {
  protectedContent?: Notifications.ProtectedNotificationContent;
  projectId: string;
  organizationId: string;
  deliveryId: string;
  locale?: string;
  displayName?: string;
}

/** One retention pass per 15-minute bucket. */
export const RETENTION_PERIOD_MS = 15 * 60_000;
/** Longer than one pass and shorter than the bucket. */
export const RETENTION_LEASE_MS = 10 * 60_000;

export interface NotificationRetentionInput {
  run: ScheduledTaskRun;
}
