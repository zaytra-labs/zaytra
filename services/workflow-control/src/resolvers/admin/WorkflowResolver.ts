import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { PreloadNotFoundError, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import type { WorkflowRun } from "../../repositories/WorkflowRunRepository.js";
import { relationKey } from "../../loaders/Loader.js";
import type { DbosWorkflowStepsArgs } from "../../api/graphql-admin/generated/types.js";
import { encodeWorkflowId } from "./globalIds.js";
import { epochDate, requireRouter } from "./helpers.js";
import { WorkflowControlType } from "./WorkflowControlType.js";

@TypePolicy<WorkflowResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
@SubgraphReference()
export class WorkflowResolver extends WorkflowControlType<string, WorkflowRun> {
  async $preload() {
    const row = await this.$ctx.loaders.workflow.load(this.$props);
    if (!row) throw new PreloadNotFoundError("DBOS workflow not found");
    if (row.projectId !== this.$ctx.project.id) {
      throw new PreloadNotFoundError("DBOS workflow not found");
    }
    return row;
  }

  private live() {
    return this.$ctx.loaders.liveWorkflow.load(this.$props);
  }
  async id() {
    const row = await this.$data;
    return encodeWorkflowId({ applicationId: row.applicationId, workflowId: row.workflowId });
  }
  workflowId() {
    return this.$get("workflowId");
  }
  async application() {
    return this.resolvers.application(await this.$get("applicationId"));
  }
  async project() {
    const id = await this.$get("projectId");
    return id
      ? { __typename: "Project", id: encodeGlobalIdByType(id, GlobalIdEntity.Project) }
      : null;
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
  async workflowConfigName() {
    return (await this.live())?.WorkflowConfigName ?? null;
  }
  status() {
    return this.$get("status");
  }
  applicationVersion() {
    return this.$get("applicationVersion");
  }
  queueName() {
    return this.$get("queueName");
  }
  executorId() {
    return this.$get("executorId");
  }
  async input() {
    return null;
  }
  async output() {
    return null;
  }
  async error() {
    return null;
  }
  async request() {
    return null;
  }
  recoveryAttempts() {
    return this.$get("recoveryAttempts");
  }
  async priority() {
    const value = (await this.live())?.Priority;
    return value == null ? null : Number(value);
  }
  async queuePartitionKey() {
    return (await this.live())?.QueuePartitionKey ?? null;
  }
  async deduplicationId() {
    return (await this.live())?.DeduplicationID ?? null;
  }
  async timeoutMilliseconds() {
    return (await this.live())?.WorkflowTimeoutMS ?? null;
  }
  async deadlineAt() {
    return epochDate((await this.live())?.WorkflowDeadlineEpochMS);
  }
  async delayUntil() {
    return epochDate((await this.live())?.DelayUntilEpochMS);
  }
  createdAt() {
    return this.$get("createdAt");
  }
  sourceUpdatedAt() {
    return this.$get("sourceUpdatedAt");
  }
  async dequeuedAt() {
    return (await this.live())?.DequeuedAt ?? null;
  }
  completedAt() {
    return this.$get("completedAt");
  }
  attributes() {
    return this.$get("attributes");
  }
  async scheduleName() {
    return (await this.live())?.ScheduleName ?? null;
  }
  async parent() {
    const row = await this.$data;
    if (!row.parentWorkflowId) return null;
    const parent = await this.$ctx.loaders.workflowByIdentity.load(
      relationKey(row.applicationId, row.parentWorkflowId),
    );
    return parent ? this.resolvers.workflow(parent.id) : null;
  }
  async forkedFrom() {
    const row = await this.$data;
    if (!row.forkedFromWorkflowId) return null;
    const source = await this.$ctx.loaders.workflowByIdentity.load(
      relationKey(row.applicationId, row.forkedFromWorkflowId),
    );
    return source ? this.resolvers.workflow(source.id) : null;
  }
  async wasForkedFrom() {
    return (await this.live())?.WasForkedFrom ?? false;
  }
  steps(args: DbosWorkflowStepsArgs = {}) {
    return this.resolvers.workflowStepConnection({ workflowInternalId: this.$props, ...args });
  }
  async events() {
    const row = await this.$data;
    const response = await requireRouter(this.$ctx.router).read(row.applicationId, {
      type: "get_workflow_events",
      workflow_id: row.workflowId,
    });
    return (response.events ?? []).map((event) => ({
      key: event.key,
      value: null,
    }));
  }
  async notifications() {
    const row = await this.$data;
    const response = await requireRouter(this.$ctx.router).read(row.applicationId, {
      type: "get_workflow_notifications",
      workflow_id: row.workflowId,
    });
    return (response.notifications ?? []).map((notification) => ({
      topic: notification.topic,
      message: null,
      createdAt: new Date(notification.created_at_epoch_ms).toISOString(),
      consumed: notification.consumed,
    }));
  }
  async streams() {
    const row = await this.$data;
    const response = await requireRouter(this.$ctx.router).read(row.applicationId, {
      type: "get_workflow_streams",
      workflow_id: row.workflowId,
    });
    return (response.streams ?? []).map((stream) => ({
      key: stream.key,
      values: stream.values.map(() => null),
    }));
  }
}
