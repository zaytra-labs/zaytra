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
  emitEvent,
} from "@zaytra/service-runtime";
import { Kernel } from "../../kernel/Kernel.js";
import type { RunScriptContext } from "../../kernel/types.js";
import { TransactionalStep } from "../MediaTransactionalStep.js";
import { CommandEffects } from "../CommandEffects.js";
import type { FileHardDeleteOutput } from "../file-hard-delete/dto/index.js";
import { FileDeleteScript } from "./scripts/index.js";
import type { FileDeleteWorkflowInput, FileDeleteWorkflowResult } from "./dto/index.js";

@Injectable()
export class FileDeleteWorkflow extends BrokerWorkflows<
  FileDeleteWorkflowInput,
  FileDeleteWorkflowResult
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

  @Workflow("fileDelete")
  @Policy<FileDeleteWorkflowInput>({
    resource: "project.data",
    action: "write",
    organizationId: (_self, input) => input.context.organizationId,
    domain: (_self, input) => `project:${input.context.projectId}`,
  })
  run(
    input: FileDeleteWorkflowInput,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<FileDeleteWorkflowResult> {
    const context: RunScriptContext = { ...input.context };
    return this.kernel.runWithWorkflowContext(context, async () => {
      const { result, application } = await this.deleteFile(input, context, workflowContext);
      if (!result.deletedFileId || !result.generation) {
        return result;
      }
      if (application) {
        await new CommandEffects(this.transactionKernel, workflowContext).run("emitDeleted", () =>
          this.emitDeleted(input, application, workflowContext),
        );
      }
      if (input.permanent) {
        const outcome = await this.startHardDelete(input, result.generation, workflowContext);
        if (!outcome.deleted) {
          let code = "DELETION_BLOCKED";
          if (outcome.skipped === "in_use") {
            code = "FILE_IN_USE";
          } else if (outcome.skipped === "busy") {
            code = "FILE_BEING_DELETED";
          }
          return {
            deletedFileId: null,
            userErrors: [
              { field: ["fileId"], code, message: "Permanent deletion could not be completed" },
            ],
          };
        }
      }
      return { deletedFileId: result.deletedFileId, userErrors: result.userErrors };
    });
  }

  @TransactionalStep()
  private deleteFile(
    input: FileDeleteWorkflowInput,
    context: RunScriptContext,
    registry?: WorkflowExecutionContext,
  ) {
    return this.kernel.repository.commandResults.once(registry, "fileDelete", async () => {
      const result = await this.kernel.runScript(
        FileDeleteScript,
        { id: input.fileId, permanent: input.permanent },
        context,
      );
      const application = result.changed
        ? await this.kernel.repository.commandResults.application(
            { type: GlobalIdEntity.File, id: input.fileId },
            [0],
          )
        : undefined;
      return { result, application };
    });
  }

  @ChildWorkflowStep()
  private startHardDelete(
    input: FileDeleteWorkflowInput,
    generation: string,
    workflowContext?: WorkflowExecutionContext,
  ) {
    return this.broker.runWorkflow<FileHardDeleteOutput>(
      "media.fileHardDelete",
      {
        fileId: input.fileId,
        generation,
        context: { organizationId: input.context.organizationId },
      },
      {
        source: "workflow",
        workflowId: DBOS.workflowID!,
        stepId: "startFileHardDelete",
        callId: input.fileId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
  }

  @ChildWorkflowStep()
  private async emitDeleted(
    input: FileDeleteWorkflowInput,
    application: import("@zaytra/event-contracts").CommandApplicationFact,
    workflowContext?: WorkflowExecutionContext,
  ): Promise<void> {
    const accepted = await emitEvent(
      this.broker,
      {
        eventType: "fileDeleted",
        audit: aggregateMutationAudit("fileDeleted", {
          applications: [application],
          projectId: input.context.projectId,
          action: "DELETE",
          command: "fileDelete",
          aggregate: { type: GlobalIdEntity.File, id: input.fileId },
          operations: [
            {
              position: 0,
              type: "fileDelete",
              action: "DELETE",
              target: { type: GlobalIdEntity.File, id: input.fileId },
              changes: [],
            },
          ],
        }),
        payload: {
          fileId: input.fileId,
          projectId: input.context.projectId,
        },
        context: { organizationId: input.context.organizationId, userId: input.context.userId },
        subject: { type: GlobalIdEntity.File, id: input.fileId },
        actor: input.context.userId ? { type: "user", id: input.context.userId } : undefined,
        emitKey: `file:${input.fileId}`,
      },
      {
        source: "workflow",
        workflowId: workflowContext!.commandId!,
        stepId: "emitFileDeleted",
        callId: input.fileId,
        organizationId: input.context.organizationId,
      },
      { workflowContext: eventWorkflowContext(input.context.organizationId, workflowContext) },
    );
    if (!accepted?.eventId || accepted.status !== "pending") {
      throw new Error("MEDIA_SOFT_EVENT_NOT_ACCEPTED");
    }
  }
}
