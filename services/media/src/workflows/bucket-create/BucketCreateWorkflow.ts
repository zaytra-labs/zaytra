import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { aggregateMutationAudit } from "@zaytra/event-contracts";
import { Inject, Injectable } from "@nestjs/common";
import {
  eventWorkflowContext,
  type WorkflowExecutionContext,
  BrokerWorkflows,
  ChildWorkflowStep,
  DBOS,
  InjectBroker,
  Policy,
  ServiceBroker,
  Workflow,
} from "@zaytra/service-runtime";
import { emitPlatformEvent } from "@zaytra/service-runtime/platform";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import { BucketCreateScript } from "./scripts/index.js";
import type { BucketCreateWorkflowInput, BucketCreateWorkflowResult } from "./dto/index.js";

@Injectable()
export class BucketCreateWorkflow extends BrokerWorkflows<
  BucketCreateWorkflowInput,
  BucketCreateWorkflowResult
> {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }
  get transactionKernel(): Kernel {
    return this.kernel;
  }
  @Workflow("bucketCreate")
  @Policy<BucketCreateWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: BucketCreateWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<BucketCreateWorkflowResult> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      const result = await this.createBucket(input, context);
      if (result.bucket) {
        await this.emitCreated(input, result.bucket.id, workflowContext);
      }
      return result;
    });
  }
  @TransactionalStep()
  private createBucket(input: BucketCreateWorkflowInput, context: RunScriptContext) {
    return this.kernel.runScript(BucketCreateScript, input.params, context);
  }
  @ChildWorkflowStep()
  private async emitCreated(
    input: BucketCreateWorkflowInput,
    bucketId: string,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    await emitPlatformEvent(
      this.broker,
      {
        eventType: "bucketCreated",
        payload: {
          bucketId,
          projectId: input.context.projectId,
          audit: aggregateMutationAudit("bucketCreated", {
            projectId: input.context.projectId,
            action: "CREATE",
            command: "bucketCreate",
            aggregate: { type: GlobalIdEntity.Bucket, id: bucketId },
            operations: [
              {
                position: 0,
                type: "bucketCreate",
                action: "CREATE",
                target: { type: GlobalIdEntity.Bucket, id: bucketId },
                changes: [],
              },
            ],
          }),
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.Bucket, id: bucketId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `bucket:${bucketId}`,
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "emitBucketCreated",
        callId: bucketId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }
}
