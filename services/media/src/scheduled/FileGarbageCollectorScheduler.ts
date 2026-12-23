import { serviceHasRole } from "@zaytra/service-config";
import { Injectable, Logger } from "@nestjs/common";
import { Cron, CronExpression } from "@nestjs/schedule";
import { InjectBroker, ServiceBroker } from "@zaytra/service-runtime";
import { Kernel } from "../kernel/Kernel.js";
import type { FileGarbageCollectorInput } from "../workflows/index.js";

const HOUR_MS = 3_600_000;
/** Longer than one pass and shorter than the hourly bucket. */
const GC_LEASE_MS = 45 * 60_000;

/**
 * Scheduled service for file garbage collection.
 *
 * Runs hourly to:
 * 1. Reset stuck files in DELETING state (>6 hours) back to SOFT_DELETED
 * 2. Hard delete files that have been soft-deleted for >30 days
 *
 * The hour bucket is claimed before the start, so a bucket already claimed or completed is not
 * run again even after its DBOS history is removed. The scheduler does not wait for the result.
 */
@Injectable()
export class FileGarbageCollectorScheduler {
  private readonly logger = new Logger(FileGarbageCollectorScheduler.name);

  constructor(@InjectBroker("media") private readonly broker: ServiceBroker) {}

  @Cron(CronExpression.EVERY_HOUR)
  async handleGarbageCollection(): Promise<void> {
    if (!serviceHasRole("media", "scheduler")) {
      return;
    }
    if (!Kernel.isInitialized()) {
      this.logger.warn("Kernel not initialized, skipping GC run");
      return;
    }

    try {
      const run = await this.broker.startScheduledWorkflow<FileGarbageCollectorInput>(
        "media.fileGarbageCollectorGlobal",
        { periodMs: HOUR_MS, leaseMs: GC_LEASE_MS, input: (claimed) => ({ run: claimed }) },
      );
      if (run) {
        this.logger.debug(`Started garbage collection ${run.bucket}, attempt ${run.attempt}`);
      }
    } catch (error) {
      this.logger.error("Failed to start garbage collection workflow", error);
    }
  }
}
