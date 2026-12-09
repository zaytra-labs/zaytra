import { isConductorMessageType, type ExecutorResponse } from "./conductorWebSocketProtocol.js";
import type { ConductorCommandInput } from "./conductorWebSocketGateway.js";

type Rule = (value: unknown) => boolean;
const text: Rule = (v) => typeof v === "string";
const number: Rule = (v) => typeof v === "number" && Number.isFinite(v);
const bool: Rule = (v) => typeof v === "boolean";
const object: Rule = (v) => v !== null && typeof v === "object" && !Array.isArray(v);
const optional =
  (rule: Rule): Rule =>
  (v) =>
    v === undefined || rule(v);
const nullable =
  (rule: Rule): Rule =>
  (v) =>
    v === null || rule(v);
const array =
  (rule: Rule): Rule =>
  (v) =>
    Array.isArray(v) && v.every(rule);
const shape =
  (fields: Record<string, Rule>): Rule =>
  (v) =>
    object(v) && Object.entries(fields).every(([k, r]) => r((v as Record<string, unknown>)[k]));
const strings = array(text);
const fields = (names: string, rule: Rule) =>
  Object.fromEntries(names.split(" ").map((name) => [name, rule]));
const workflow = shape({
  WorkflowUUID: text,
  WasForkedFrom: bool,
  ...fields(
    "Status WorkflowName WorkflowClassName WorkflowConfigName AuthenticatedUser AssumedRole AuthenticatedRoles Input Output Error CreatedAt UpdatedAt QueueName ApplicationVersion ExecutorID WorkflowTimeoutMS WorkflowDeadlineEpochMS DeduplicationID Priority QueuePartitionKey DequeuedAt ForkedFrom ParentWorkflowID DelayUntilEpochMS CompletedAt Attributes ScheduleName",
    optional(text),
  ),
});
const schedule = shape({
  ...fields("schedule_id schedule_name workflow_name schedule status", text),
  workflow_class_name: optional(text),
  context: optional(text),
  ...fields("last_fired_at cron_timezone queue_name", nullable(text)),
  automatic_backfill: bool,
});
const queue = shape({
  name: text,
  ...fields(
    "concurrency worker_concurrency rate_limit_max rate_limit_period_sec partition_concurrency partition_worker_concurrency partition_rate_limit_max partition_rate_limit_period_sec",
    nullable(number),
  ),
  application_name: nullable(text),
  priority_enabled: bool,
  partition_queue: bool,
  polling_interval_sec: number,
});
const aggregate = shape({
  group: (v) => object(v) && Object.values(v as object).every(nullable(text)),
  ...fields(
    "count min_created_at max_queue_wait_ms max_total_latency_ms max_duration_ms",
    optional(nullable(number)),
  ),
});
const responses: Record<string, Rule> = {
  executor_info: shape({
    ...fields("executor_id application_version hostname language dbos_version", text),
    executor_metadata: optional(object),
  }),
  ...fields(
    "recovery cancel delete resume restart retention import_workflow alert pause_schedule resume_schedule set_latest_application_version",
    shape({ success: bool }),
  ),
  list_workflows: shape({ output: array(workflow) }),
  list_queued_workflows: shape({ output: array(workflow) }),
  get_workflow: shape({ output: optional(workflow) }),
  exist_pending_workflows: shape({ exist: bool }),
  list_steps: shape({
    output: optional(
      array(
        shape({
          function_id: number,
          function_name: text,
          ...fields(
            "output error child_workflow_id started_at_epoch_ms completed_at_epoch_ms",
            optional(text),
          ),
        }),
      ),
    ),
  }),
  fork_workflow: shape({ new_workflow_id: optional(text) }),
  get_metrics: shape({
    metrics: array(shape({ metric_type: text, metric_name: text, value: number })),
  }),
  export_workflow: shape({ serialized_workflow: nullable(text) }),
  list_schedules: shape({ output: array(schedule) }),
  get_schedule: shape({ output: optional(schedule) }),
  backfill_schedule: shape({ workflow_ids: strings }),
  trigger_schedule: shape({ workflow_id: optional(text) }),
  list_application_versions: shape({
    output: array(
      shape({
        version_id: text,
        version_name: text,
        version_timestamp: number,
        created_at: number,
      }),
    ),
  }),
  get_workflow_events: shape({ events: optional(array(shape({ key: text, value: text }))) }),
  get_workflow_notifications: shape({
    notifications: optional(
      array(
        shape({
          topic: nullable(text),
          message: text,
          created_at_epoch_ms: number,
          consumed: bool,
        }),
      ),
    ),
  }),
  get_workflow_streams: shape({ streams: optional(array(shape({ key: text, values: strings }))) }),
  get_workflow_aggregates: shape({ output: array(aggregate) }),
  get_step_aggregates: shape({ output: array(aggregate) }),
  fork_from_failure: shape({ forked_workflow_ids: optional(strings) }),
  list_queues: shape({ output: array(queue) }),
  get_queue: shape({ output: nullable(queue) }),
};

export function validateResponse(value: unknown): asserts value is ExecutorResponse {
  if (!object(value)) throw new Error("PROTOCOL_ERROR: expected response object");
  const v = value as Record<string, unknown>;
  if (
    !isConductorMessageType(v.type) ||
    !text(v.request_id) ||
    !optional(text)(v.error_message) ||
    (!v.error_message && !responses[v.type](v))
  )
    throw new Error("PROTOCOL_ERROR: invalid executor payload");
}

export const readCommands = new Set([
  "executor_info",
  "list_workflows",
  "list_queued_workflows",
  "get_workflow",
  "exist_pending_workflows",
  "list_steps",
  "get_metrics",
  "export_workflow",
  "list_schedules",
  "get_schedule",
  "list_application_versions",
  "get_workflow_events",
  "get_workflow_notifications",
  "get_workflow_streams",
  "get_workflow_aggregates",
  "get_step_aggregates",
  "list_queues",
  "get_queue",
]);

const stringFilter: Rule = (v) => text(v) || strings(v);
const search = shape({
  ...fields(
    "workflow_name authenticated_user status application_version forked_from parent_workflow_id queue_name workflow_id_prefix executor_id schedule_name",
    optional(stringFilter),
  ),
  ...fields(
    "start_time end_time completed_after completed_before dequeued_after dequeued_before",
    optional(text),
  ),
  ...fields(
    "limit offset",
    optional((v) => number(v) && Number.isInteger(v) && (v as number) >= 0),
  ),
  ...fields(
    "sort_desc load_input load_output queues_only was_forked_from has_parent",
    optional(bool),
  ),
  workflow_uuids: optional(strings),
  attributes: optional(object),
});
const commands: Record<string, Rule> = {
  ...fields("executor_info list_application_versions list_queues", object),
  recovery: shape({ executor_ids: strings }),
  cancel: shape({ workflow_id: text, workflow_ids: optional(strings), cancel_children: bool }),
  delete: shape({ workflow_id: text, workflow_ids: optional(strings), delete_children: bool }),
  resume: shape({ workflow_id: text, workflow_ids: optional(strings), queue_name: optional(text) }),
  ...fields(
    "restart get_workflow list_steps get_workflow_events get_workflow_notifications get_workflow_streams",
    shape({
      workflow_id: text,
      ...fields("load_input load_output", optional(bool)),
      ...fields("limit offset", optional(number)),
    }),
  ),
  list_workflows: shape({ body: (v) => search(v) && shape({ sort_desc: bool })(v) }),
  list_queued_workflows: shape({ body: (v) => search(v) && shape({ sort_desc: bool })(v) }),
  exist_pending_workflows: shape({ executor_id: text, application_version: text }),
  fork_workflow: shape({
    body: shape({
      workflow_id: text,
      start_step: (v) => number(v) && Number.isInteger(v) && (v as number) >= 0,
      ...fields(
        "application_version new_workflow_id queue_name queue_partition_key",
        optional(text),
      ),
    }),
  }),
  retention: shape({
    body: shape({
      ...fields("gc_cutoff_epoch_ms gc_rows_threshold timeout_cutoff_epoch_ms", optional(number)),
    }),
  }),
  get_metrics: shape({ start_time: text, end_time: text, metric_class: text }),
  export_workflow: shape({ workflow_id: text, export_children: bool }),
  import_workflow: shape({ serialized_workflow: text }),
  alert: shape({
    name: text,
    message: text,
    metadata: (v) => object(v) && Object.values(v as object).every(text),
  }),
  list_schedules: shape({
    body: shape({
      ...fields("status workflow_name schedule_name_prefix", optional(stringFilter)),
      context_contains: optional(text),
      load_context: optional(bool),
    }),
  }),
  ...fields(
    "get_schedule pause_schedule resume_schedule trigger_schedule",
    shape({ schedule_name: text, load_context: optional(bool) }),
  ),
  backfill_schedule: shape({ schedule_name: text, start: text, end: text }),
  set_latest_application_version: shape({ version_name: text }),
  get_queue: shape({ name: text }),
  get_workflow_aggregates: shape({
    body: shape({
      ...fields(
        "group_by_status group_by_name group_by_queue_name group_by_executor_id group_by_application_version select_count select_min_created_at select_max_queue_wait_ms select_max_total_latency_ms queues_only was_forked_from has_parent",
        optional(bool),
      ),
      ...fields(
        "status name app_version executor_id queue_name workflow_id_prefix workflow_uuids authenticated_user forked_from parent_workflow_id schedule_name",
        optional(strings),
      ),
      ...fields(
        "start_time end_time completed_after completed_before dequeued_after dequeued_before",
        optional(text),
      ),
      time_bucket_size_ms: optional(number),
      attributes: optional(object),
    }),
  }),
  get_step_aggregates: shape({
    body: shape({
      ...fields(
        "group_by_function_name group_by_status select_count select_max_duration_ms",
        optional(bool),
      ),
      ...fields("status function_name workflow_id_prefix", optional(strings)),
      ...fields("completed_after completed_before", optional(text)),
      time_bucket_size_ms: optional(number),
    }),
  }),
  fork_from_failure: shape({
    body: shape({
      workflow_ids: strings,
      ...fields(
        "application_version queue_name queue_partition_key from_step_name",
        optional(text),
      ),
      ...fields("from_last_failure from_last_step", optional(bool)),
      from_step: optional(number),
    }),
  }),
};

export function validateCommand(
  value: unknown,
): asserts value is ConductorCommandInput<
  import("./conductorWebSocketProtocol.js").ConductorMessageType
> {
  if (!object(value)) throw new Error("INVALID_COMMAND: expected object");
  const v = value as Record<string, unknown>;
  if (!isConductorMessageType(v.type) || !commands[v.type](v))
    throw new Error("INVALID_COMMAND: malformed command");
  if ("request_id" in v) throw new Error("INVALID_COMMAND: request_id is server owned");
}
