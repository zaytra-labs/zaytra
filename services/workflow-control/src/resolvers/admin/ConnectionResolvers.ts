import type { ApplicationConnectionInput } from "../../repositories/ApplicationRepository.js";
import type { ExecutorConnectionInput } from "../../repositories/ExecutorRepository.js";
import type { WorkflowDefinitionConnectionInput } from "../../repositories/WorkflowDefinitionRepository.js";
import { InconsistentWorkflowDefinitionError } from "../../repositories/WorkflowDefinitionRepository.js";
import { GraphQLError } from "graphql";
import type { WorkflowRunConnectionInput } from "../../repositories/WorkflowRunRepository.js";
import { BaseConnectionResolver } from "./connection/BaseConnectionResolver.js";

export class ApplicationConnectionResolver extends BaseConnectionResolver<
  ApplicationConnectionInput,
  string
> {
  $preload() {
    return this.$ctx.repository.applications.getConnection(this.$props);
  }
  protected createNodeResolver(id: string) {
    return this.resolvers.application(id);
  }
}

type ScopedInput<T> = T & { applicationId: string };
type ApplicationProjectScopedInput<T> = T & { applicationId: string; projectId: string };

export class WorkflowDefinitionConnectionResolver extends BaseConnectionResolver<
  ScopedInput<WorkflowDefinitionConnectionInput>,
  string
> {
  async $preload() {
    const { applicationId, ...input } = this.$props;
    try {
      return await this.$ctx.repository.definitions.getConnection(applicationId, input);
    } catch (error) {
      if (error instanceof InconsistentWorkflowDefinitionError)
        throw new GraphQLError(error.message, { extensions: { code: error.code } });
      throw error;
    }
  }
  protected createNodeResolver(id: string) {
    return this.resolvers.workflowDefinition(id);
  }
}

export class ExecutorConnectionResolver extends BaseConnectionResolver<
  ApplicationProjectScopedInput<ExecutorConnectionInput>,
  string
> {
  async $preload() {
    const { applicationId, projectId, ...input } = this.$props;
    const executorIds = await this.$ctx.repository.runs.executorIdsForProject(
      applicationId,
      projectId,
    );
    return this.$ctx.repository.executors.getConnection(applicationId, {
      ...input,
      scope: { executorId: { _in: executorIds } },
    });
  }
  protected createNodeResolver(id: string) {
    return this.resolvers.executor(id);
  }
}

type WorkflowConnectionProps = WorkflowRunConnectionInput & {
  applicationId?: string;
  projectId?: string;
};

export class WorkflowConnectionResolver extends BaseConnectionResolver<
  WorkflowConnectionProps,
  string
> {
  $preload() {
    const { applicationId, projectId, ...input } = this.$props;
    return this.$ctx.repository.runs.getConnection({ applicationId, projectId }, input);
  }
  protected createNodeResolver(id: string) {
    return this.resolvers.workflow(id);
  }
}
