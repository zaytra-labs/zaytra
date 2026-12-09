import { PreloadNotFoundError, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import type { Executor } from "../../repositories/models/index.js";
import { encodeExecutorId } from "./globalIds.js";
import { WorkflowControlType } from "./WorkflowControlType.js";

@TypePolicy<ExecutorResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
@SubgraphReference()
export class ExecutorResolver extends WorkflowControlType<string, Executor> {
  async $preload() {
    const row = await this.$ctx.loaders.executor.load(this.$props);
    if (
      !row ||
      !(await this.$ctx.repository.runs.hasExecutorForProject(
        row.applicationId,
        row.executorId,
        this.$ctx.project.id,
      ))
    )
      throw new PreloadNotFoundError("DBOS executor not found");
    return row;
  }
  async id() {
    const row = await this.$data;
    return encodeExecutorId(row.applicationId, row.id);
  }
  async application() {
    return this.resolvers.application(await this.$get("applicationId"));
  }
  executorId() {
    return this.$get("executorId");
  }
  applicationVersion() {
    return this.$get("applicationVersion");
  }
  runtime() {
    return this.$get("runtime");
  }
  instance() {
    return this.$get("instance");
  }
  state() {
    return this.$get("state");
  }
  capabilities() {
    return this.$get("capabilities");
  }
  registeredAt() {
    return this.$get("registeredAt");
  }
  lastHeartbeatAt() {
    return this.$get("lastHeartbeatAt");
  }
  disconnectedAt() {
    return this.$get("disconnectedAt");
  }
  retiredAt() {
    return this.$get("retiredAt");
  }
}
