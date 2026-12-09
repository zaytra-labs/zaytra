import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  Workflow,
  InjectBroker,
  ServiceBroker,
  eventWorkflowContext,
} from "@zaytra/service-runtime";
import { DBOS } from "@dbos-inc/dbos-sdk";
import pMap from "p-map";
import { Kernel } from "../../kernel/Kernel.js";
import type { FileGarbageCollectorInput, FileGarbageCollectorOutput } from "./dto/index.js";

const STUCK_TIMEOUT_HOURS = 6;
const ERROR_COOLDOWN_HOURS = 6;
const RETENTION_DAYS = 30;
const BATCH_LIMIT = 100;
const MAX_RESET_BATCHES = 10;
const MAX_GC_BATCHES = 50;
const PARALLEL_WORKFLOWS = 10;

function hoursAgo(hours: number): Date {
  return new Date(Date.now() - hours * 60 * 60 * 1000);
}

function daysAgo(days: number): Date {
  return new Date(Date.now() - days * 24 * 60 * 60 * 1000);
}

export type { FileGarbageCollectorInput, FileGarbageCollectorOutput } from "./dto/index.js";

@Injectable()
export class FileGarbageCollectorGlobalWorkflow extends BrokerWorkflows {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  private get repository() {
    return this.kernel.getServices().repository;
  }

  @Workflow("fileGarbageCollectorGlobal")
  async run(input: FileGarbageCollectorInput): Promise<FileGarbageCollectorOutput> {
    const fileDeletionStateRepo = this.repository.fileDeletionState;

    const abandoned = await this.repository.file.findAbandonedPrivateEvidence(BATCH_LIMIT);
    for (const fileId of abandoned) {
      const claimed = await this.repository.txManager.run(async () => {
        await this.repository.file.lockById(fileId);
        if (!(await this.repository.file.isAbandonedPrivateEvidence(fileId))) return false;
        await this.repository.file.softDelete(fileId);
        await fileDeletionStateRepo.softDeleteIfEligible(fileId);
        return true;
      });
      if (claimed) await this.startHardDeleteWorkflow(fileId);
    }

    // Phase 1: Reset stuck DELETING -> SOFT_DELETED (with error marking)
    let totalStuck = 0;
    for (let i = 0; i < MAX_RESET_BATCHES; i++) {
      const count = await fileDeletionStateRepo.resetStuckDeleting({
        stuckSince: hoursAgo(STUCK_TIMEOUT_HOURS),
        limit: BATCH_LIMIT,
      });
      totalStuck += count;
      if (count === 0) {
        break;
      }
    }
    if (totalStuck > 0) {
      this.logger.warn(`Reset ${totalStuck} stuck DELETING files (marked as RETRYABLE)`);
    }

    // Phase 2: Pick SOFT_DELETED files for hard delete
    let batchesProcessed = 0;
    while (batchesProcessed < MAX_GC_BATCHES) {
      const batch = await fileDeletionStateRepo.findSoftDeletedForGC({
        cutoffDate: daysAgo(RETENTION_DAYS),
        errorCooldown: hoursAgo(ERROR_COOLDOWN_HOURS),
        limit: BATCH_LIMIT,
      });

      if (batch.length === 0) {
        break;
      }

      await pMap(
        batch,
        async (deletionState) => {
          try {
            await this.startHardDeleteWorkflow(deletionState.fileId);
          } catch (error) {
            this.logger.error(
              `Failed to start hard delete workflow for fileId=${deletionState.fileId}: ${error}`,
            );
          }
        },
        { concurrency: PARALLEL_WORKFLOWS, stopOnError: false },
      );

      batchesProcessed++;
    }

    if (batchesProcessed === MAX_GC_BATCHES) {
      this.logger.log(`GC hit max batches limit (${MAX_GC_BATCHES}), will continue next run`);
    }

    // Last step: the hourly bucket is done, the scheduler will not occupy it again.
    await this.broker.completeScheduledTask(input.run);

    return { stuckReset: totalStuck, batchesProcessed };
  }

  private async startHardDeleteWorkflow(fileId: string): Promise<void> {
    const file = await this.repository.file.findAnyById(fileId);
    if (!file) return;
    const assetGroup = await this.repository.assetGroup.findById(file.assetGroupId);
    if (!assetGroup) return;
    await this.broker.runWorkflow(
      "media.fileHardDelete",
      { fileId, context: { organizationId: assetGroup.ownerId } },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "hardDelete",
        callId: fileId,
      },
      { workflowContext: eventWorkflowContext(assetGroup.ownerId) },
    );
  }
}
