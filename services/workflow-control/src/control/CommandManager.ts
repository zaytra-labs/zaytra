import type { ServiceContext } from "../context/types.js";
import { decodeExecutorId, decodeWorkflowId } from "../resolvers/admin/globalIds.js";
import { ControlError } from "./errors.js";
import { RepositoryError } from "../repositories/common.js";
import type { ExecutorResponse } from "../api/websocket/conductorWebSocketProtocol.js";

export interface CommandResult {
  success: boolean;
  result: ExecutorResponse | null;
  newWorkflowId: string | null;
  userErrors: Array<{ code: string; message: string; field: string[] | null }>;
}

export interface CancelRequest {
  workflowId: string;
  reason?: string;
  cancelChildren: boolean;
}

export interface ResumeRequest {
  workflowId: string;
  reason?: string;
  queueName?: string;
}

export interface ForkRequest extends ResumeRequest {
  startStep: number;
  applicationVersion?: string;
  newWorkflowId?: string;
  queuePartitionKey?: string;
}

export interface RecoverRequest {
  executorIncarnationId: string;
  reason?: string;
}

export class CommandManager {
  constructor(private readonly context: ServiceContext) {}

  cancel(input: CancelRequest) {
    return this.forWorkflow(input.workflowId, input.reason, {
      type: "cancel",
      workflow_id: "",
      cancel_children: input.cancelChildren,
    });
  }

  resume(input: ResumeRequest) {
    return this.forWorkflow(input.workflowId, input.reason, {
      type: "resume",
      workflow_id: "",
      queue_name: input.queueName ?? undefined,
    });
  }

  fork(input: ForkRequest) {
    return this.forWorkflow(input.workflowId, input.reason, {
      type: "fork_workflow",
      body: {
        workflow_id: "",
        start_step: input.startStep,
        application_version: input.applicationVersion ?? undefined,
        new_workflow_id: input.newWorkflowId ?? undefined,
        queue_name: input.queueName ?? undefined,
        queue_partition_key: input.queuePartitionKey ?? undefined,
      },
    });
  }

  async recover(input: RecoverRequest): Promise<CommandResult> {
    try {
      const target = decodeExecutorId(input.executorIncarnationId);
      const executor = await this.context.repository.executors.findById(
        target.applicationId,
        target.id,
      );
      if (!executor)
        return error("NOT_FOUND", "Executor incarnation not found", [
          "input",
          "executorIncarnationId",
        ]);
      if (
        !(await this.context.repository.runs.isExecutorExclusiveToProject(
          executor.applicationId,
          executor.executorId,
          this.context.project.id,
        ))
      ) {
        return error("NOT_FOUND", "Executor incarnation not found", [
          "input",
          "executorIncarnationId",
        ]);
      }
      const router = this.context.router;
      if (!router) throw new ControlError("CONTROL_PLANE_UNAVAILABLE", 503);
      const result = await router.recover(executor.applicationId, executor.id, {
        actor: this.context.user.id,
        comment: input.reason,
        projectId: this.context.project.id,
      });
      return { success: true, result, newWorkflowId: null, userErrors: [] };
    } catch (cause) {
      return this.toResult(cause, ["input", "executorIncarnationId"]);
    }
  }

  private async forWorkflow(
    globalId: string,
    reason: string | undefined,
    command:
      | { type: "cancel"; workflow_id: string; cancel_children: boolean }
      | { type: "resume"; workflow_id: string; queue_name?: string }
      | {
          type: "fork_workflow";
          body: {
            workflow_id: string;
            start_step: number;
            application_version?: string;
            new_workflow_id?: string;
            queue_name?: string;
            queue_partition_key?: string;
          };
        },
  ): Promise<CommandResult> {
    try {
      const target = decodeWorkflowId(globalId);
      const workflow = await this.context.repository.runs.findById(
        target.applicationId,
        target.workflowId,
      );
      if (!workflow || workflow.projectId !== this.context.project.id) {
        return error("NOT_FOUND", "Workflow not found", ["input", "workflowId"]);
      }
      if (command.type === "fork_workflow") command.body.workflow_id = workflow.workflowId;
      else command.workflow_id = workflow.workflowId;
      const router = this.context.router;
      if (!router) throw new ControlError("CONTROL_PLANE_UNAVAILABLE", 503);
      const result = await router.request(workflow.applicationId, command, {
        actor: this.context.user.id,
        comment: reason,
        projectId: this.context.project.id,
      });
      const newWorkflowId =
        result.type === "fork_workflow" ? (result.new_workflow_id ?? null) : null;
      return { success: true, result, newWorkflowId, userErrors: [] };
    } catch (cause) {
      return this.toResult(cause, ["input", "workflowId"]);
    }
  }

  private toResult(cause: unknown, field: string[]): CommandResult {
    if (cause instanceof ControlError && cause.statusCode >= 500) throw cause;
    if (cause instanceof RepositoryError || cause instanceof ControlError) {
      return error(cause.code, cause.message, field);
    }
    if (cause instanceof Error && cause.message.includes("Global ID")) {
      return error("INVALID_ID", "Invalid global ID", field);
    }
    throw cause;
  }
}

function error(code: string, message: string, field: string[] | null): CommandResult {
  return {
    success: false,
    result: null,
    newWorkflowId: null,
    userErrors: [{ code, message, field }],
  };
}
