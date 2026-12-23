import { Inject, Injectable } from "@nestjs/common";
import type { Media } from "@zaytra/broker-contracts";
import type { CommandApplicationFact } from "@zaytra/event-contracts";
import {
  BrokerWorkflows,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  RetryableError,
  ServiceBroker,
  SideEffectStep,
  Workflow,
  retryDurableOperation,
  type WorkflowExecutionContext,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import {
  purgeStep,
  type Job,
  type PurgeStep,
  type PhaseResult,
  type Phase,
} from "../../services/lifecycle/purge.js";
import { requireSettled } from "../../repositories/lifecycle/receipts.js";
import type { Fact } from "../../services/lifecycle/transitions.js";
import { publishLifecycle } from "../../services/lifecycle/events.js";
import { publishProject } from "../../services/project/projectLifecycleEvents.js";
import {
  closeProjectMedia,
  waitForMedia,
  unlinkProjectMedia,
  requireUnlinkReceipt,
  cleanupRetry,
} from "../../services/project/projectMedia.js";
import { CommandEffects } from "../CommandEffects.js";
import { TransactionalStep } from "../IamTransactionalStep.js";

function requireScheduler(
  ctx?: WorkflowExecutionContext,
): asserts ctx is WorkflowExecutionContext & { commandId: string } {
  if (
    !ctx?.commandId ||
    !ctx.requestHash ||
    ctx.callerService !== "iam" ||
    ctx.scope.kind !== "instance" ||
    ctx.authorization
  ) {
    throw Error("FORBIDDEN");
  }
}

/** Only short IAM transactions occupy aggregate_mutations. */
@Injectable()
export class PurgeStepWorkflow extends BrokerWorkflows<PurgeStep, PhaseResult | null> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }
  @Workflow("purgeStep")
  run(input: PurgeStep, ctx?: WorkflowExecutionContext) {
    requireScheduler(ctx);
    return this.commit(input, ctx);
  }
  @TransactionalStep()
  private commit(input: PurgeStep, ctx: WorkflowExecutionContext) {
    const kernel = this.transactionKernel;
    // The durable claim is its own receipt. A busy observation has no domain effect.
    if (input.phase === "claim") {
      return purgeStep(kernel, input);
    }
    return kernel.repository.commandResults.once(ctx, "purge." + input.phase, () =>
      purgeStep(kernel, input),
    );
  }
}

/** A direct parent can wait for cleanup and for queued children without holding a mutation slot. */
@Injectable()
export class PurgeTenantWorkflow extends BrokerWorkflows<{ job: Job }, void> {
  constructor(
    @InjectBroker("iam") broker: ServiceBroker,
    @Inject(Kernel) readonly transactionKernel: Kernel,
  ) {
    super(broker);
  }
  @Workflow("purgeTenant")
  async run({ job }: { job: Job }, ctx?: WorkflowExecutionContext) {
    requireScheduler(ctx);
    let attempt = 0;
    let claimed = await retryDurableOperation(() =>
      this.phase(job, "claim", ctx.commandId, attempt),
    );
    // If a child was claimed between the scan and the lock, wait outside the
    // mutation queue. A busy read must never become the final claim receipt.
    while (claimed?.waiting) {
      await DBOS.sleep(30_000);
      ++attempt;
      claimed = await retryDurableOperation(() => this.phase(job, "claim", ctx.commandId, attempt));
    }
    if (!claimed) {
      return;
    }
    const effects = new CommandEffects(this.transactionKernel, ctx);
    for (const id of claimed.projects) {
      await effects.run("close:" + id, () =>
        waitForMedia(() => retryDurableOperation(() => this.closeProject(id))),
      );
      await effects.run("unlink:" + id, () => retryDurableOperation(() => this.unlinkProject(id)));
    }
    if (!job.projectId) {
      await effects.run("logos", () => retryDurableOperation(() => this.logos(job.organizationId)));
      await effects.run("closeOrganization", () =>
        waitForMedia(() => retryDurableOperation(() => this.closeGroup(job.organizationId))),
      );
      await effects.run("unlinkOrganization", () =>
        retryDurableOperation(() => this.unlinkGroup(job.organizationId)),
      );
    }
    const release = await retryDurableOperation(() => this.phase(job, "release", ctx.commandId));
    if (
      !release ||
      !release.applications ||
      JSON.stringify(release.projects) !== JSON.stringify(claimed.projects)
    ) {
      throw Error("Inconsistent purge release");
    }
    for (const application of release.applications) {
      await effects.run("deleted:" + application.subject.id, () =>
        retryDurableOperation(() => this.projectDeleted(job.organizationId, application, ctx)),
      );
    }
    if (release.fact) {
      const fact = release.fact;
      await effects.run("purged", () =>
        retryDurableOperation(() => this.organizationPurged(fact, ctx.commandId)),
      );
    }
    await retryDurableOperation(() => this.waitForReceipts(job));
    if (!(await retryDurableOperation(() => this.phase(job, "finish", ctx.commandId)))) {
      throw Error("Purge settlement failed");
    }
  }

  @TransactionalStep()
  private waitForReceipts(job: Job) {
    return requireSettled(this.transactionKernel.repository.txManager.getConnection(), job);
  }

  @ChildWorkflowStep()
  private phase(job: Job, phase: Phase, purgeId: string, attempt = 0) {
    const { organizationId: org, projectId } = job;
    const key = projectId ? org + ":project:" + projectId : org + ":organization:" + org;
    return this.broker.runWorkflow<PhaseResult | null, PurgeStep>(
      "iam.purgeStep",
      { job, phase, purgeId },
      {
        source: "content",
        operation: "purgeStep",
        resourceId: job.requestId,
        content: {
          job,
          phase,
          purgeId,
          attempt,
          ...(phase === "claim" ? { run: DBOS.workflowID ?? purgeId } : {}),
        },
        onFailed: "restart",
      },
      { queueName: "aggregate_mutations", enqueueOptions: { queuePartitionKey: key } },
    );
  }

  @ChildWorkflowStep()
  private projectDeleted(
    organizationId: string,
    application: CommandApplicationFact,
    ctx: WorkflowExecutionContext,
  ) {
    return publishProject(
      this.broker,
      { organizationId, projectId: application.subject.id },
      { eventType: "projectDeleted" },
      application,
      {
        ...ctx,
        scope: { kind: "organization", organizationId, instanceId: ctx.scope.instanceId },
      },
    );
  }
  @ChildWorkflowStep()
  private organizationPurged(fact: Fact, commandId: string) {
    return publishLifecycle(
      this.broker,
      this.transactionKernel.workflow.instanceId,
      commandId,
      fact,
    );
  }
  @SideEffectStep({ retry: cleanupRetry })
  private closeProject(id: string) {
    return closeProjectMedia(this.broker, id);
  }
  @SideEffectStep({ retry: cleanupRetry })
  private unlinkProject(id: string) {
    return unlinkProjectMedia(this.broker, id);
  }
  @SideEffectStep({ retry: cleanupRetry })
  private async logos(organizationId: string) {
    const result = await this.broker.call<{ closed: boolean }>("media.closeLogoOwner", {
      organizationId,
    });
    if (!result.closed) {
      throw new RetryableError("Unable to close organization logos");
    }
  }
  @SideEffectStep({ retry: cleanupRetry })
  private async closeGroup(ownerId: string) {
    const result = await this.broker.call<
      Media.DeleteAssetGroupResult,
      Media.DeleteAssetGroupParams
    >("media.deleteAssetGroup", { ownerType: "organization", ownerId });
    if (result.userErrors[0]?.code === "MEDIA_CLOSING") {
      return false;
    }
    if (result.userErrors.length) {
      throw new RetryableError("Unable to close organization media");
    }
    return true;
  }
  @SideEffectStep({ retry: cleanupRetry })
  private async unlinkGroup(entityId: string) {
    const result = await this.broker.call<Media.EntityDeletedResult, Media.EntityDeletedParams>(
      "media.entityDeleted",
      { entityRef: { service: "iam", entityType: "organization", entityId } },
    );
    requireUnlinkReceipt(result);
  }
}
