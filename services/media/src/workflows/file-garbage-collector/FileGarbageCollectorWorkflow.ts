import { ProfileCollection } from "../../lifecycle/ProfileCollection.js";
import { Inject, Injectable } from "@nestjs/common";
import {
  BrokerWorkflows,
  Workflow,
  InjectBroker,
  ServiceBroker,
  WorkflowStep,
  SideEffectStep,
  ChildWorkflowStep,
  DBOS,
} from "@zaytra/service-runtime";
import pMap from "p-map";
import { Kernel } from "../../kernel/Kernel.js";
import type { FileGarbageCollectorInput, FileGarbageCollectorOutput } from "./dto/index.js";
import { CollectionRepository, type Phase } from "../../repositories/CollectionRepository.js";
import { ManagedUpload } from "../../repositories/ManagedUpload.js";
import { requestRemoval, type RemovalTarget } from "../../lifecycle/requestRemoval.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
export type { FileGarbageCollectorInput, FileGarbageCollectorOutput } from "./dto/index.js";

@Injectable()
export class FileGarbageCollectorGlobalWorkflow extends BrokerWorkflows {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }
  private get collection() {
    return new CollectionRepository(this.transactionKernel.repository);
  }
  private get uploads() {
    return new ManagedUpload(this.transactionKernel.repository, this.transactionKernel.storage);
  }

  @Workflow("fileGarbageCollectorGlobal")
  async run(input: FileGarbageCollectorInput): Promise<FileGarbageCollectorOutput> {
    const at = new Date(await DBOS.now()).toISOString();
    let after: string | null = null;
    for (let i = 0; i < 10; i++) {
      const attempts = await this.reservations(after, at);
      for (const row of attempts) {
        after = row.id;
        if (!row.abandoned && row.workflow_id) {
          const status = (await DBOS.getWorkflowStatus(row.workflow_id))?.status;
          if (
            !status ||
            !["SUCCESS", "ERROR", "CANCELLED", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"].includes(status)
          ) {
            continue;
          }
        }
        try {
          if (row.project_id && !(await this.matchesOwner(row.project_id, row.organization_id))) {
            this.logger.warn({ id: row.id }, "Upload cleanup lacks a verified organization");
            continue;
          }
          await this.compensate(row.id);
        } catch {
          this.logger.error({ id: row.id }, "Media upload compensation pending");
        }
      }
      if (attempts.length < 100) {
        break;
      }
    }
    let stuckReset = 0,
      batchesProcessed = 0,
      attempted = 0,
      deleted = 0,
      failed = 0,
      skipped = 0;
    const profiles = await this.profileBatch(at);
    const outcomes = await pMap(
      profiles,
      async ({ id }) => {
        try {
          return (await this.removeProfile(id, at)) ? "deleted" : "skipped";
        } catch {
          this.logger.error({ fileId: id }, "Profile disposal pending");
          return "failed";
        }
      },
      { concurrency: 10 },
    );
    if (profiles.length) {
      batchesProcessed++;
    }
    attempted += outcomes.length;
    deleted += outcomes.filter((x) => x === "deleted").length;
    skipped += outcomes.filter((x) => x === "skipped").length;
    failed += outcomes.filter((x) => x === "failed").length;
    for (const phase of ["stale", "pending", "trash", "expired"] as const) {
      after = null;
      let stamp: string | undefined;
      for (let index = 0; index < (phase === "stale" ? 10 : 50); index++) {
        const targets: RemovalTarget[] = await this.batch(phase, at, after, stamp);
        if (!targets.length) {
          break;
        }
        after = targets[targets.length - 1]!.fileId;
        stamp = targets[targets.length - 1]!.stamp;
        if (phase !== "stale") {
          batchesProcessed++;
        }
        if (index === (phase === "stale" ? 9 : 49)) {
          this.logger.warn({ phase }, "Media collection reached its batch limit");
        }
        const ready: RemovalTarget[] = [];
        for (const target of targets) {
          if (phase === "stale" && target.previous && !target.storagePending) {
            const status = (
              await DBOS.getWorkflowStatus(target.previous.workflowId).catch(() => null)
            )?.status;
            if (
              status &&
              ["SUCCESS", "ERROR", "CANCELLED", "MAX_RECOVERY_ATTEMPTS_EXCEEDED"].includes(status)
            ) {
              if (await this.reset(target.previous)) {
                stuckReset++;
              }
            } else {
              this.logger.warn(
                { fileId: target.fileId },
                "Media deletion workflow active or unknown",
              );
            }
            continue;
          }
          if (phase === "expired" && !(await this.expire(target, at))) {
            this.logger.warn({ fileId: target.fileId }, "Media retention blocked or changed");
            continue;
          }
          ready.push(target);
        }
        const unresolved = ready.some((target) => target.projectId)
          ? await this.unresolvedOwners(ready)
          : [];
        if (unresolved.length) {
          await this.deferUnresolved(unresolved);
          skipped += unresolved.length;
          attempted += unresolved.length;
        }
        const blocked = new Set(unresolved.map((target) => target.fileId));
        const verified = ready.filter((target) => !blocked.has(target.fileId));
        // Start children in fixed groups so that replay preserves their order.
        const results = [];
        for (let offset = 0; offset < verified.length; offset += 10) {
          results.push(
            ...(await Promise.all(
              verified.slice(offset, offset + 10).map(async (target) => {
                try {
                  const result = await this.remove(target);
                  if (!result.deleted) {
                    this.logger.warn(
                      { fileId: target.fileId, phase, reason: result.skipped },
                      "Media removal skipped",
                    );
                  }
                  return result.deleted ? "deleted" : "skipped";
                } catch {
                  this.logger.error({ fileId: target.fileId, phase }, "Media removal pending");
                  return "failed";
                }
              }),
            )),
          );
        }
        attempted += results.length;
        deleted += results.filter((outcome) => outcome === "deleted").length;
        skipped += results.filter((outcome) => outcome === "skipped").length;
        failed += results.filter((outcome) => outcome === "failed").length;
        if (targets.length < 100) {
          break;
        }
      }
    }
    await this.broker.completeScheduledTask(input.run);
    return { stuckReset, batchesProcessed, attempted, deleted, skipped, failed };
  }
  private get profiles() {
    return new ProfileCollection(this.transactionKernel.repository, this.transactionKernel.storage);
  }
  @WorkflowStep()
  private profileBatch(at: string) {
    return this.profiles.batch(at);
  }
  @SideEffectStep()
  private removeProfile(id: string, at: string) {
    return this.profiles.remove(id, at);
  }
  @WorkflowStep()
  private reservations(after: string | null, at: string) {
    return this.uploads.expired(after, at);
  }
  @WorkflowStep()
  private async matchesOwner(projectId: string, expected: string | null) {
    const { organizationId } = await this.broker.call<{ organizationId: string | null }>(
      "iam.mediaProjectOrganization",
      { projectId },
    );
    return !!expected && organizationId === expected;
  }
  @SideEffectStep()
  private compensate(id: string) {
    return this.uploads.compensate(id);
  }
  @WorkflowStep()
  private batch(phase: Phase, at: string, after: string | null, stamp?: string) {
    return this.collection.batch(phase, at, after, undefined, stamp);
  }
  @WorkflowStep()
  private async unresolvedOwners(targets: RemovalTarget[]) {
    const projects = new Set(targets.flatMap(({ projectId }) => (projectId ? [projectId] : [])));
    const bindings = await pMap(
      projects,
      async (projectId) => {
        try {
          const { organizationId } = await this.broker.call<{ organizationId: string | null }>(
            "iam.mediaProjectOrganization",
            { projectId },
          );
          return [projectId, organizationId] as const;
        } catch {
          this.logger.warn({ projectId }, "Cannot verify the project organization");
          return [projectId, null] as const;
        }
      },
      { concurrency: 10 },
    );
    const owners = new Map(bindings);
    return targets.filter(
      ({ projectId, organizationId }) => projectId && owners.get(projectId) !== organizationId,
    );
  }
  @TransactionalStep()
  private deferUnresolved(targets: RemovalTarget[]) {
    return this.collection.deferUnresolved(targets);
  }
  @TransactionalStep()
  private reset(token: import("../../types/deletion.js").DeleteAttempt) {
    return this.transactionKernel.repository.fileDeletionState.failClaim(
      token,
      "stuck deleting timeout",
      false,
      "RETRYABLE",
    );
  }
  @TransactionalStep()
  private expire(target: RemovalTarget, at: string) {
    return this.collection.prepare(target, at);
  }
  @ChildWorkflowStep()
  private remove(target: RemovalTarget) {
    return requestRemoval(this.broker, target, DBOS.workflowID!);
  }
}
