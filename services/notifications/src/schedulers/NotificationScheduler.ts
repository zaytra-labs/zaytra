import { Injectable, Logger } from "@nestjs/common";
import { Interval } from "@nestjs/schedule";
import { InjectBroker, ServiceBroker } from "@zaytra/service-runtime";
import { serviceHasRole } from "@zaytra/service-config";
import {
  RETENTION_LEASE_MS,
  RETENTION_PERIOD_MS,
  type NotificationRetentionInput,
} from "../workflows/types.js";

/**
 * Starts the retention pass once per 15-minute bucket. The bucket is claimed before the start, so
 * a bucket already claimed or completed is not run again even after its DBOS history is removed.
 * The scheduler does not wait for the result.
 */
@Injectable()
export class NotificationScheduler {
  private readonly logger = new Logger(NotificationScheduler.name);

  constructor(@InjectBroker("notifications") private readonly broker: ServiceBroker) {}

  @Interval(RETENTION_PERIOD_MS)
  async enforceRetention(): Promise<void> {
    if (!serviceHasRole("notifications", "scheduler")) {
      return;
    }
    try {
      await this.broker.startScheduledWorkflow<NotificationRetentionInput>(
        "notifications.retentionGlobal",
        {
          periodMs: RETENTION_PERIOD_MS,
          leaseMs: RETENTION_LEASE_MS,
          input: (run) => ({ run }),
        },
      );
    } catch (error) {
      this.logger.error("Failed to start notification retention workflow", error);
    }
  }
}
