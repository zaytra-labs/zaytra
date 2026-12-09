import { PreloadNotFoundError } from "@zaytra/graphql-resolver";
import type { WorkflowDefinition } from "../../repositories/WorkflowDefinitionRepository.js";
import { WorkflowControlType } from "./WorkflowControlType.js";

export class WorkflowDefinitionResolver extends WorkflowControlType<string, WorkflowDefinition> {
  async $preload() {
    const row = await this.$ctx.loaders.definition.load(this.$props);
    if (!row) throw new PreloadNotFoundError("DBOS workflow definition not found");
    return row;
  }
  async application() {
    return this.resolvers.application(await this.$get("applicationId"));
  }
  service() {
    return this.$get("service");
  }
  workflowName() {
    return this.$get("workflowName");
  }
  workflowClassName() {
    return this.$get("workflowClassName");
  }
  applicationVersion() {
    return this.$get("applicationVersion");
  }
  workerGroup() {
    return this.$get("workerGroup");
  }
  queueName() {
    return this.$get("queueName");
  }
  metadata() {
    return this.$get("metadata");
  }
}
