import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { ProfileCollection } from "./ProfileCollection.js";
import type { ServiceBroker } from "@zaytra/service-runtime";
import { randomUUID } from "node:crypto";
import pMap from "p-map";
import type { Kernel } from "../kernel/Kernel.js";
import { ManagedUpload } from "../repositories/ManagedUpload.js";
import { CollectionRepository } from "../repositories/CollectionRepository.js";
import { requestRemoval, type RemovalTarget } from "./requestRemoval.js";

/** One call keeps advancing batches while they make progress, within this budget. */
const DRAIN_BUDGET_MS = 15_000;

/** The closed provision survives the final batch. */
export class OwnerClosure {
  constructor(
    private readonly kernel: Kernel,
    private readonly broker: ServiceBroker,
  ) {}
  private async stopped(id: string, allowUnstarted = false) {
    const status = (await this.kernel.workflow.retrieve(id).getStatus())?.status;
    return status
      ? ["SUCCESS", "ERROR", "CANCELLED", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"].includes(status)
      : allowUnstarted;
  }

  async drain(id: string) {
    const deadline = Date.now() + DRAIN_BUDGET_MS;
    for (;;) {
      const outcome = await this.advance(id);
      if (outcome !== "progress" || Date.now() >= deadline) {
        return outcome === "done";
      }
    }
  }

  private async advance(id: string): Promise<"done" | "progress" | "waiting"> {
    const repo = this.kernel.repository;
    const group = await repo.assetGroup.findById(id);
    if (!group) {
      return "done";
    }
    if (!group.closing) {
      throw new Error("MEDIA_OWNER_OPEN");
    }
    if (group.ownerType === "project" && group.organizationId) {
      for (const job of await repo.urlUploadJob.closingJobs(group.ownerId, group.organizationId)) {
        if (!job.admitted && !(await this.stopped(job.admission_workflow_id))) {
          continue;
        }
        // A failed admission may never have enqueued some positions. The job lock
        // fences their initial PROCESSING transition before they can write bytes.
        const terminal = await pMap(
          job.workers,
          (worker) => this.stopped(worker, !job.admitted && job.queued.includes(worker)),
          { concurrency: 5 },
        );
        if (terminal.every(Boolean)) {
          await repo.urlUploadJob.retireClosedJob(job.id, id, job.workers, job.queued);
        }
      }
    }
    const collection = new CollectionRepository(repo);
    const uploads = new ManagedUpload(repo, this.kernel.storage);
    const now = fromEpochMilliseconds(Date.now());
    for (const attempt of await uploads.expired(null, now, id)) {
      if (attempt.abandoned || !attempt.workflow_id || (await this.stopped(attempt.workflow_id))) {
        await uploads.compensate(attempt.id);
      }
    }
    if (group.ownerType === "user_profile") {
      const profiles = new ProfileCollection(repo, this.kernel.storage);
      const batch = await profiles.batch(now, id);
      // A failed removal keeps its durable claim. The next call retries the same object.
      const removed = await pMap(batch, (row) => profiles.remove(row.id, now).catch(() => false), {
        concurrency: 10,
      });
      return this.outcome(id, removed.some(Boolean));
    }
    let targets: RemovalTarget[] = await collection.batch("pending", now, null, id);
    if (!targets.length) {
      const batch = await repo.txManager.run(() => collection.closureBatch(group));
      if (!batch) {
        return "waiting";
      }
      targets = batch;
    }
    const operation = `media-close:${id}:${randomUUID()}`;
    const removed = await pMap(
      targets,
      async (target) => {
        try {
          const result = await requestRemoval(this.broker, target, operation);
          if (!result.deleted && result.skipped !== "busy") {
            throw new Error("MEDIA_CLOSURE_INCOMPLETE");
          }
          return result.deleted;
        } catch (error) {
          const state = await repo.fileDeletionState.findByFileId(target.fileId);
          if (
            state?.generation === target.generation &&
            (state.deletionErrorCode || state.deletionState === "DELETING")
          ) {
            return false;
          }
          if (
            await repo.fileDeletionState.receipt(
              target.fileId,
              target.generation,
              target.organizationId,
            )
          ) {
            return false;
          }
          throw error;
        }
      },
      { concurrency: 10, stopOnError: false },
    );
    return this.outcome(id, removed.some(Boolean));
  }

  private async outcome(id: string, progressed: boolean) {
    const repo = this.kernel.repository;
    if ((await repo.assetGroup.finishClosure(id)) || !(await repo.assetGroup.findById(id))) {
      return "done" as const;
    }
    return progressed ? ("progress" as const) : ("waiting" as const);
  }
}
