import { PreloadNotFoundError, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import { GraphQLError } from "graphql";
import type { Application } from "../../repositories/models/index.js";
import type {
  DbosApplicationExecutorsArgs,
  DbosApplicationMetricsArgs,
  DbosApplicationQueueArgs,
  DbosApplicationScheduleArgs,
  DbosApplicationSchedulesArgs,
  DbosApplicationStepAggregatesArgs,
  DbosApplicationWorkflowAggregatesArgs,
  DbosApplicationWorkflowDefinitionsArgs,
  DbosApplicationWorkflowsArgs,
} from "../../api/graphql-admin/generated/types.js";
import { encodeApplicationId } from "./globalIds.js";
import {
  epochDate,
  parseJson,
  relayInput,
  requireRouter,
  workflowWhereToProtocol,
} from "./helpers.js";
import { WorkflowControlType } from "./WorkflowControlType.js";

@TypePolicy<ApplicationResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
@SubgraphReference()
export class ApplicationResolver extends WorkflowControlType<string, Application> {
  async $preload() {
    const row = await this.$ctx.loaders.application.load(this.$props);
    if (!row) throw new PreloadNotFoundError("DBOS application not found");
    return row;
  }

  id() {
    return encodeApplicationId(this.$props);
  }
  name() {
    return this.$get("name");
  }
  environment() {
    return this.$get("environment");
  }
  systemSchema() {
    return this.$get("systemSchema");
  }
  enabled() {
    return this.$get("enabled");
  }
  executorTimeoutSeconds() {
    return this.$get("executorTimeoutSeconds");
  }
  createdAt() {
    return this.$get("createdAt");
  }
  updatedAt() {
    return this.$get("updatedAt");
  }

  async controlAvailable() {
    return (await this.$ctx.repository.control.candidates(this.$props)).length > 0;
  }

  workflowDefinitions(args: DbosApplicationWorkflowDefinitionsArgs = {}) {
    return this.resolvers.workflowDefinitionConnection({
      applicationId: this.$props,
      ...relayInput(args),
    });
  }
  executors(args: DbosApplicationExecutorsArgs = {}) {
    return this.resolvers.executorConnection({
      applicationId: this.$props,
      projectId: this.$ctx.project.id,
      ...relayInput(args),
    });
  }
  workflows(args: DbosApplicationWorkflowsArgs = {}) {
    return this.resolvers.workflowConnection({
      applicationId: this.$props,
      projectId: this.$ctx.project.id,
      ...relayInput(args),
    });
  }
  async versions() {
    const response = await requireRouter(this.$ctx.router).read(this.$props, {
      type: "list_application_versions",
    });
    return response.output.map((value) => ({
      id: value.version_id,
      name: value.version_name,
      versionTimestamp: new Date(value.version_timestamp).toISOString(),
      createdAt: new Date(value.created_at).toISOString(),
    }));
  }

  async queues() {
    const response = await requireRouter(this.$ctx.router).read(this.$props, {
      type: "list_queues",
    });
    return response.output.map((queue) => this.mapQueue(queue));
  }

  async queue(args: DbosApplicationQueueArgs) {
    const response = await requireRouter(this.$ctx.router).read(this.$props, {
      type: "get_queue",
      name: args.name,
    });
    return response.output ? this.mapQueue(response.output) : null;
  }

  async schedules(args: DbosApplicationSchedulesArgs = {}) {
    const where = args.where;
    const response = await requireRouter(this.$ctx.router).read(this.$props, {
      type: "list_schedules",
      body: {
        status: where?.statuses ?? undefined,
        workflow_name: where?.workflowNames ?? undefined,
        schedule_name_prefix: where?.namePrefixes ?? undefined,
        // Project schedules contain its ID verbatim: the executor skips rows of other projects.
        context_contains: this.$ctx.project.id,
        // Context is required internally to enforce the gateway-selected project scope.
        load_context: true,
      },
    });
    return response.output
      .filter((schedule) => scheduleProjectId(schedule.context) === this.$ctx.project.id)
      .map((schedule) => this.mapSchedule(schedule, where?.includeContext ?? false));
  }

  async schedule(args: DbosApplicationScheduleArgs) {
    const response = await requireRouter(this.$ctx.router).read(this.$props, {
      type: "get_schedule",
      schedule_name: args.name,
      load_context: true,
    });
    return response.output && scheduleProjectId(response.output.context) === this.$ctx.project.id
      ? this.mapSchedule(response.output, true)
      : null;
  }

  async metrics(args: DbosApplicationMetricsArgs) {
    void args;
    throw tenantScopeUnavailable("DBOS metrics");
  }

  async workflowAggregates(args: DbosApplicationWorkflowAggregatesArgs) {
    const input = args.input;
    const hasGrouping = Boolean(
      input.groupByStatus ||
      input.groupByWorkflowName ||
      input.groupByQueueName ||
      input.groupByExecutorId ||
      input.groupByApplicationVersion ||
      input.timeBucketMilliseconds,
    );
    const response = await requireRouter(this.$ctx.router).read(this.$props, {
      type: "get_workflow_aggregates",
      body: {
        // DBOS requires at least one grouping dimension. Use status internally and
        // collapse the rows below when GraphQL requests an ungrouped aggregate.
        group_by_status: input.groupByStatus || !hasGrouping,
        group_by_name: input.groupByWorkflowName ?? false,
        group_by_queue_name: input.groupByQueueName ?? false,
        group_by_executor_id: input.groupByExecutorId ?? false,
        group_by_application_version: input.groupByApplicationVersion ?? false,
        select_count: input.includeCount ?? true,
        select_min_created_at: input.includeEarliestCreatedAt ?? false,
        select_max_queue_wait_ms: input.includeMaximumQueueWaitMilliseconds ?? false,
        select_max_total_latency_ms: input.includeMaximumTotalLatencyMilliseconds ?? false,
        time_bucket_size_ms: input.timeBucketMilliseconds
          ? Number(input.timeBucketMilliseconds)
          : undefined,
        ...workflowWhereToProtocol(input.where),
        attributes: { zaytraProjectId: this.$ctx.project.id },
      },
    });
    const rows = hasGrouping ? response.output : collapseWorkflowAggregates(response.output);
    return rows.map((row) => ({
      group: row.group,
      count: row.count == null ? null : String(row.count),
      earliestCreatedAt: epochDate(row.min_created_at),
      maximumQueueWaitMilliseconds:
        row.max_queue_wait_ms == null ? null : String(row.max_queue_wait_ms),
      maximumTotalLatencyMilliseconds:
        row.max_total_latency_ms == null ? null : String(row.max_total_latency_ms),
    }));
  }

  async stepAggregates(args: DbosApplicationStepAggregatesArgs) {
    void args;
    throw tenantScopeUnavailable("DBOS step aggregates");
  }

  private mapQueue(queue: {
    name: string;
    concurrency: number | null;
    worker_concurrency: number | null;
    rate_limit_max: number | null;
    rate_limit_period_sec: number | null;
    priority_enabled: boolean;
    partition_queue: boolean;
    partition_concurrency: number | null;
    partition_worker_concurrency: number | null;
    partition_rate_limit_max: number | null;
    partition_rate_limit_period_sec: number | null;
    polling_interval_sec: number;
  }) {
    return {
      application: this.resolvers.application(this.$props),
      name: queue.name,
      concurrency: queue.concurrency,
      workerConcurrency: queue.worker_concurrency,
      partitionConcurrency: queue.partition_concurrency,
      partitionWorkerConcurrency: queue.partition_worker_concurrency,
      rateLimit:
        queue.rate_limit_max == null || queue.rate_limit_period_sec == null
          ? null
          : { limitPerPeriod: queue.rate_limit_max, periodSeconds: queue.rate_limit_period_sec },
      partitionRateLimit:
        queue.partition_rate_limit_max == null || queue.partition_rate_limit_period_sec == null
          ? null
          : {
              limitPerPeriod: queue.partition_rate_limit_max,
              periodSeconds: queue.partition_rate_limit_period_sec,
            },
      priorityEnabled: queue.priority_enabled,
      partitioned: queue.partition_queue,
      pollingIntervalSeconds: queue.polling_interval_sec,
    };
  }

  private mapSchedule(
    schedule: {
      schedule_id: string;
      schedule_name: string;
      workflow_name: string;
      workflow_class_name?: string;
      schedule: string;
      status: string;
      context?: string;
      last_fired_at: string | null;
      automatic_backfill: boolean;
      cron_timezone: string | null;
      queue_name: string | null;
    },
    includeContext: boolean,
  ) {
    return {
      application: this.resolvers.application(this.$props),
      id: schedule.schedule_id,
      name: schedule.schedule_name,
      workflowName: schedule.workflow_name,
      workflowClassName: schedule.workflow_class_name ?? null,
      cronExpression: schedule.schedule,
      status: schedule.status,
      context: includeContext ? parseJson(schedule.context) : null,
      lastFiredAt: schedule.last_fired_at,
      automaticBackfill: schedule.automatic_backfill,
      timezone: schedule.cron_timezone,
      queueName: schedule.queue_name,
    };
  }
}

function collapseWorkflowAggregates(
  rows: Array<{
    group: Record<string, string | null>;
    count?: number | null;
    min_created_at?: number | null;
    max_queue_wait_ms?: number | null;
    max_total_latency_ms?: number | null;
  }>,
) {
  if (!rows.length) return [];
  const values = (key: "min_created_at" | "max_queue_wait_ms" | "max_total_latency_ms") =>
    rows.flatMap((row) => (row[key] == null ? [] : [row[key]]));
  const minimumCreatedAt = values("min_created_at");
  const maximumQueueWait = values("max_queue_wait_ms");
  const maximumTotalLatency = values("max_total_latency_ms");
  return [
    {
      group: {},
      count: rows.some((row) => row.count != null)
        ? rows.reduce((total, row) => total + (row.count ?? 0), 0)
        : null,
      min_created_at: minimumCreatedAt.length ? Math.min(...minimumCreatedAt) : null,
      max_queue_wait_ms: maximumQueueWait.length ? Math.max(...maximumQueueWait) : null,
      max_total_latency_ms: maximumTotalLatency.length ? Math.max(...maximumTotalLatency) : null,
    },
  ];
}

function tenantScopeUnavailable(resource: string): GraphQLError {
  return new GraphQLError(`${resource} cannot be scoped to the selected project`, {
    extensions: { code: "TENANT_SCOPE_UNAVAILABLE" },
  });
}

function scheduleProjectId(serialized: string | undefined): string | null {
  return findProjectId(parseJson(serialized));
}

function findProjectId(value: unknown): string | null {
  if (!value || typeof value !== "object") return null;
  if (Array.isArray(value)) {
    for (const item of value) {
      const projectId = findProjectId(item);
      if (projectId) return projectId;
    }
    return null;
  }
  const record = value as Record<string, unknown>;
  for (const key of ["zaytraProjectId", "projectId"]) {
    if (typeof record[key] === "string" && record[key]) return record[key];
  }
  for (const item of Object.values(record)) {
    const projectId = findProjectId(item);
    if (projectId) return projectId;
  }
  return null;
}
