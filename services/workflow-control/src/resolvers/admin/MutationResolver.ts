import { ApolloMutation, TypePolicy, ZodResolver } from "@zaytra/graphql-resolver";
import { CommandManager } from "../../control/CommandManager.js";
import type {
  WorkflowControlMutationExecutorRecoverArgs,
  WorkflowControlMutationWorkflowCancelArgs,
  WorkflowControlMutationWorkflowForkArgs,
  WorkflowControlMutationWorkflowResumeArgs,
} from "../../api/graphql-admin/generated/types.js";
import {
  DbosExecutorRecoverInputSchema,
  DbosWorkflowCancelInputSchema,
  DbosWorkflowForkInputSchema,
  DbosWorkflowResumeInputSchema,
} from "../../api/graphql-admin/generated/schemas.js";
import { WorkflowControlType } from "./WorkflowControlType.js";

@ApolloMutation
export class MutationResolver extends WorkflowControlType<Record<string, never>> {
  workflowControlMutation() {
    return this.resolvers.workflowControlMutation({});
  }
}

@TypePolicy<WorkflowControlMutationResolver>({
  resource: "project.data",
  action: "write",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class WorkflowControlMutationResolver extends WorkflowControlType<Record<string, never>> {
  @ZodResolver(DbosWorkflowCancelInputSchema())
  async workflowCancel(args: WorkflowControlMutationWorkflowCancelArgs) {
    return this.payload(
      await new CommandManager(this.$ctx).cancel({
        workflowId: args.input.workflowId,
        reason: args.input.reason ?? undefined,
        cancelChildren: args.input.cancelChildren ?? false,
      }),
    );
  }

  @ZodResolver(DbosWorkflowResumeInputSchema())
  async workflowResume(args: WorkflowControlMutationWorkflowResumeArgs) {
    return this.payload(
      await new CommandManager(this.$ctx).resume({
        workflowId: args.input.workflowId,
        reason: args.input.reason ?? undefined,
        queueName: args.input.queueName ?? undefined,
      }),
    );
  }

  @ZodResolver(DbosWorkflowForkInputSchema())
  async workflowFork(args: WorkflowControlMutationWorkflowForkArgs) {
    return this.payload(
      await new CommandManager(this.$ctx).fork({
        workflowId: args.input.workflowId,
        reason: args.input.reason ?? undefined,
        startStep: args.input.startStep,
        applicationVersion: args.input.applicationVersion ?? undefined,
        newWorkflowId: args.input.newWorkflowId ?? undefined,
        queueName: args.input.queueName ?? undefined,
        queuePartitionKey: args.input.queuePartitionKey ?? undefined,
      }),
    );
  }

  @ZodResolver(DbosExecutorRecoverInputSchema())
  async executorRecover(args: WorkflowControlMutationExecutorRecoverArgs) {
    return this.payload(
      await new CommandManager(this.$ctx).recover({
        executorIncarnationId: args.input.executorIncarnationId,
        reason: args.input.reason ?? undefined,
      }),
    );
  }

  private payload(result: Awaited<ReturnType<CommandManager["cancel"]>>) {
    return {
      success: result.success,
      result: result.result,
      newWorkflowId: result.newWorkflowId,
      userErrors: result.userErrors,
    };
  }
}
