import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { ApolloQuery, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import type {
  ProjectDbosWorkflowsArgs,
  WorkflowControlQueryApplicationArgs,
  WorkflowControlQueryApplicationsArgs,
  WorkflowControlQueryExecutorArgs,
  WorkflowControlQueryWorkflowArgs,
} from "../../api/graphql-admin/generated/types.js";
import { decodeApplicationId, decodeExecutorId, decodeWorkflowId } from "./globalIds.js";
import { relayInput } from "./helpers.js";
import { WorkflowControlType } from "./WorkflowControlType.js";

@ApolloQuery
export class QueryResolver extends WorkflowControlType<Record<string, never>> {
  workflowControlQuery() {
    return this.resolvers.workflowControlQuery({});
  }
}

@TypePolicy<WorkflowControlQueryResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class WorkflowControlQueryResolver extends WorkflowControlType<Record<string, never>> {
  async application(args: WorkflowControlQueryApplicationArgs) {
    try {
      const id = decodeApplicationId(args.id);
      return (await this.$ctx.repository.applications.findById(id))
        ? this.resolvers.application(id)
        : null;
    } catch {
      return null;
    }
  }

  applications(args: WorkflowControlQueryApplicationsArgs = {}) {
    return this.resolvers.applicationConnection(relayInput(args));
  }

  async workflow(args: WorkflowControlQueryWorkflowArgs) {
    try {
      const identity = decodeWorkflowId(args.id);
      const row = await this.$ctx.repository.runs.findById(
        identity.applicationId,
        identity.workflowId,
      );
      if (!row || row.projectId !== this.$ctx.project.id) return null;
      this.$ctx.loaders.workflow.prime(row.id, row);
      return this.resolvers.workflow(row.id);
    } catch {
      return null;
    }
  }

  async executor(args: WorkflowControlQueryExecutorArgs) {
    try {
      const identity = decodeExecutorId(args.id);
      const row = await this.$ctx.repository.executors.findById(
        identity.applicationId,
        identity.id,
      );
      if (
        !row ||
        !(await this.$ctx.repository.runs.hasExecutorForProject(
          row.applicationId,
          row.executorId,
          this.$ctx.project.id,
        ))
      )
        return null;
      this.$ctx.loaders.executor.prime(row.id, row);
      return this.resolvers.executor(row.id);
    } catch {
      return null;
    }
  }
}

@SubgraphReference()
export class ProjectResolver extends WorkflowControlType<{ id: string }> {
  dbosWorkflows(args: ProjectDbosWorkflowsArgs = {}) {
    const projectId = decodeProjectId(this.$props.id);
    if (projectId !== this.$ctx.project.id) {
      throw new Error("Project reference is outside the current Admin context");
    }
    return this.resolvers.workflowConnection({ projectId, ...relayInput(args) });
  }
}

function decodeProjectId(value: string): string {
  return decodeGlobalIdByType(value, GlobalIdEntity.Project);
}
