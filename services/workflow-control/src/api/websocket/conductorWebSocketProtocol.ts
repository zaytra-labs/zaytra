export const conductorWebSocketPath =
  "/conductor/v1alpha1/websocket/{appName}/{conductorKey}" as const;

export const conductorMessageTypes = [
  "executor_info",
  "recovery",
  "cancel",
  "delete",
  "list_workflows",
  "list_queued_workflows",
  "resume",
  "restart",
  "get_workflow",
  "exist_pending_workflows",
  "list_steps",
  "fork_workflow",
  "retention",
  "get_metrics",
  "export_workflow",
  "import_workflow",
  "alert",
  "list_schedules",
  "get_schedule",
  "pause_schedule",
  "resume_schedule",
  "backfill_schedule",
  "trigger_schedule",
  "list_application_versions",
  "set_latest_application_version",
  "get_workflow_events",
  "get_workflow_notifications",
  "get_workflow_streams",
  "get_workflow_aggregates",
  "get_step_aggregates",
  "fork_from_failure",
  "list_queues",
  "get_queue",
] as const;

export type ConductorMessageType = (typeof conductorMessageTypes)[number];

interface Message<TType extends ConductorMessageType> {
  type: TType;
  request_id: string;
}

interface Response<TType extends ConductorMessageType> extends Message<TType> {
  error_message?: string;
}

interface SuccessResponse<TType extends ConductorMessageType> extends Response<TType> {
  success: boolean;
}

export interface WorkflowSearchBody {
  workflow_uuids?: string[];
  workflow_name?: string | string[];
  authenticated_user?: string | string[];
  start_time?: string;
  end_time?: string;
  completed_after?: string;
  completed_before?: string;
  dequeued_after?: string;
  dequeued_before?: string;
  status?: string | string[];
  application_version?: string | string[];
  forked_from?: string | string[];
  parent_workflow_id?: string | string[];
  queue_name?: string | string[];
  limit?: number;
  offset?: number;
  sort_desc: boolean;
  workflow_id_prefix?: string | string[];
  load_input?: boolean;
  load_output?: boolean;
  executor_id?: string | string[];
  queues_only?: boolean;
  was_forked_from?: boolean;
  has_parent?: boolean;
  attributes?: Record<string, unknown>;
  schedule_name?: string | string[];
}

export type QueuedWorkflowSearchBody = Omit<WorkflowSearchBody, "workflow_uuids"> & {
  workflow_uuids?: string[];
};

export interface ForkWorkflowBody {
  workflow_id: string;
  start_step: number;
  application_version?: string;
  new_workflow_id?: string;
  queue_name?: string;
  queue_partition_key?: string;
}

export interface ForkFromFailureBody {
  workflow_ids: string[];
  application_version?: string;
  queue_name?: string;
  queue_partition_key?: string;
  from_last_failure?: boolean;
  from_last_step?: boolean;
  from_step?: number;
  from_step_name?: string;
}

export interface WorkflowAggregatesBody {
  group_by_status?: boolean;
  group_by_name?: boolean;
  group_by_queue_name?: boolean;
  group_by_executor_id?: boolean;
  group_by_application_version?: boolean;
  select_count?: boolean;
  select_min_created_at?: boolean;
  select_max_queue_wait_ms?: boolean;
  select_max_total_latency_ms?: boolean;
  time_bucket_size_ms?: number;
  status?: string[];
  start_time?: string;
  end_time?: string;
  completed_after?: string;
  completed_before?: string;
  dequeued_after?: string;
  dequeued_before?: string;
  name?: string[];
  app_version?: string[];
  executor_id?: string[];
  queue_name?: string[];
  workflow_id_prefix?: string[];
  workflow_uuids?: string[];
  authenticated_user?: string[];
  forked_from?: string[];
  parent_workflow_id?: string[];
  schedule_name?: string[];
  queues_only?: boolean;
  was_forked_from?: boolean;
  has_parent?: boolean;
  attributes?: Record<string, unknown>;
}

export interface StepAggregatesBody {
  group_by_function_name?: boolean;
  group_by_status?: boolean;
  select_count?: boolean;
  select_max_duration_ms?: boolean;
  time_bucket_size_ms?: number;
  status?: string[];
  function_name?: string[];
  workflow_id_prefix?: string[];
  completed_after?: string;
  completed_before?: string;
}

/** Messages sent by Conductor to a connected DBOS executor. */
export interface ConductorCommandMap {
  executor_info: Message<"executor_info">;
  recovery: Message<"recovery"> & { executor_ids: string[] };
  cancel: Message<"cancel"> & {
    workflow_id: string;
    workflow_ids?: string[];
    cancel_children: boolean;
  };
  delete: Message<"delete"> & {
    workflow_id: string;
    workflow_ids?: string[];
    delete_children: boolean;
  };
  list_workflows: Message<"list_workflows"> & { body: WorkflowSearchBody };
  list_queued_workflows: Message<"list_queued_workflows"> & { body: QueuedWorkflowSearchBody };
  resume: Message<"resume"> & {
    workflow_id: string;
    workflow_ids?: string[];
    queue_name?: string;
  };
  restart: Message<"restart"> & { workflow_id: string };
  get_workflow: Message<"get_workflow"> & {
    workflow_id: string;
    load_input?: boolean;
    load_output?: boolean;
  };
  exist_pending_workflows: Message<"exist_pending_workflows"> & {
    executor_id: string;
    application_version: string;
  };
  list_steps: Message<"list_steps"> & {
    workflow_id: string;
    load_output?: boolean;
    limit?: number;
    offset?: number;
  };
  fork_workflow: Message<"fork_workflow"> & { body: ForkWorkflowBody };
  retention: Message<"retention"> & {
    body: {
      gc_cutoff_epoch_ms?: number;
      gc_rows_threshold?: number;
      timeout_cutoff_epoch_ms?: number;
    };
  };
  get_metrics: Message<"get_metrics"> & {
    start_time: string;
    end_time: string;
    metric_class: string;
  };
  export_workflow: Message<"export_workflow"> & {
    workflow_id: string;
    export_children: boolean;
  };
  import_workflow: Message<"import_workflow"> & { serialized_workflow: string };
  alert: Message<"alert"> & {
    name: string;
    message: string;
    metadata: Record<string, string>;
  };
  list_schedules: Message<"list_schedules"> & {
    body: {
      status?: string | string[];
      workflow_name?: string | string[];
      schedule_name_prefix?: string | string[];
      /** SQL pre-filter: only schedules whose serialized context contains this text. */
      context_contains?: string;
      load_context?: boolean;
    };
  };
  get_schedule: Message<"get_schedule"> & { schedule_name: string; load_context?: boolean };
  pause_schedule: Message<"pause_schedule"> & { schedule_name: string };
  resume_schedule: Message<"resume_schedule"> & { schedule_name: string };
  backfill_schedule: Message<"backfill_schedule"> & {
    schedule_name: string;
    start: string;
    end: string;
  };
  trigger_schedule: Message<"trigger_schedule"> & { schedule_name: string };
  list_application_versions: Message<"list_application_versions">;
  set_latest_application_version: Message<"set_latest_application_version"> & {
    version_name: string;
  };
  get_workflow_events: Message<"get_workflow_events"> & { workflow_id: string };
  get_workflow_notifications: Message<"get_workflow_notifications"> & { workflow_id: string };
  get_workflow_streams: Message<"get_workflow_streams"> & { workflow_id: string };
  get_workflow_aggregates: Message<"get_workflow_aggregates"> & {
    body: WorkflowAggregatesBody;
  };
  get_step_aggregates: Message<"get_step_aggregates"> & { body: StepAggregatesBody };
  fork_from_failure: Message<"fork_from_failure"> & { body: ForkFromFailureBody };
  list_queues: Message<"list_queues">;
  get_queue: Message<"get_queue"> & { name: string };
}

export interface WorkflowOutput {
  WorkflowUUID: string;
  Status?: string;
  WorkflowName?: string;
  WorkflowClassName?: string;
  WorkflowConfigName?: string;
  AuthenticatedUser?: string;
  AssumedRole?: string;
  AuthenticatedRoles?: string;
  Input?: string;
  Output?: string;
  Error?: string;
  CreatedAt?: string;
  UpdatedAt?: string;
  QueueName?: string;
  ApplicationVersion?: string;
  ExecutorID?: string;
  WorkflowTimeoutMS?: string;
  WorkflowDeadlineEpochMS?: string;
  DeduplicationID?: string;
  Priority?: string;
  QueuePartitionKey?: string;
  DequeuedAt?: string;
  ForkedFrom?: string;
  WasForkedFrom: boolean;
  ParentWorkflowID?: string;
  DelayUntilEpochMS?: string;
  CompletedAt?: string;
  Attributes?: string;
  ScheduleName?: string;
}

export interface WorkflowStepOutput {
  function_id: number;
  function_name: string;
  output?: string;
  error?: string;
  child_workflow_id?: string;
  started_at_epoch_ms?: string;
  completed_at_epoch_ms?: string;
}

export interface ScheduleOutput {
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
}

export interface QueueOutput {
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
  application_name: string | null;
  polling_interval_sec: number;
}

/** Messages returned by a DBOS executor to Conductor. */
export interface ExecutorResponseMap {
  executor_info: Response<"executor_info"> & {
    executor_id: string;
    application_version: string;
    hostname: string;
    language: string;
    dbos_version: string;
    executor_metadata?: Record<string, unknown>;
  };
  recovery: SuccessResponse<"recovery">;
  cancel: SuccessResponse<"cancel">;
  delete: SuccessResponse<"delete">;
  list_workflows: Response<"list_workflows"> & { output: WorkflowOutput[] };
  list_queued_workflows: Response<"list_queued_workflows"> & { output: WorkflowOutput[] };
  resume: SuccessResponse<"resume">;
  restart: SuccessResponse<"restart">;
  get_workflow: Response<"get_workflow"> & { output?: WorkflowOutput };
  exist_pending_workflows: Response<"exist_pending_workflows"> & { exist: boolean };
  list_steps: Response<"list_steps"> & { output?: WorkflowStepOutput[] };
  fork_workflow: Response<"fork_workflow"> & { new_workflow_id?: string };
  retention: SuccessResponse<"retention">;
  get_metrics: Response<"get_metrics"> & {
    metrics: { metric_type: string; metric_name: string; value: number }[];
  };
  export_workflow: Response<"export_workflow"> & { serialized_workflow: string | null };
  import_workflow: SuccessResponse<"import_workflow">;
  alert: SuccessResponse<"alert">;
  list_schedules: Response<"list_schedules"> & { output: ScheduleOutput[] };
  get_schedule: Response<"get_schedule"> & { output?: ScheduleOutput };
  pause_schedule: SuccessResponse<"pause_schedule">;
  resume_schedule: SuccessResponse<"resume_schedule">;
  backfill_schedule: Response<"backfill_schedule"> & { workflow_ids: string[] };
  trigger_schedule: Response<"trigger_schedule"> & { workflow_id?: string };
  list_application_versions: Response<"list_application_versions"> & {
    output: {
      version_id: string;
      version_name: string;
      version_timestamp: number;
      created_at: number;
    }[];
  };
  set_latest_application_version: SuccessResponse<"set_latest_application_version">;
  get_workflow_events: Response<"get_workflow_events"> & {
    events?: { key: string; value: string }[];
  };
  get_workflow_notifications: Response<"get_workflow_notifications"> & {
    notifications?: {
      topic: string | null;
      message: string;
      created_at_epoch_ms: number;
      consumed: boolean;
    }[];
  };
  get_workflow_streams: Response<"get_workflow_streams"> & {
    streams?: { key: string; values: string[] }[];
  };
  get_workflow_aggregates: Response<"get_workflow_aggregates"> & {
    output: {
      group: Record<string, string | null>;
      count?: number | null;
      min_created_at?: number | null;
      max_queue_wait_ms?: number | null;
      max_total_latency_ms?: number | null;
    }[];
  };
  get_step_aggregates: Response<"get_step_aggregates"> & {
    output: {
      group: Record<string, string | null>;
      count?: number | null;
      max_duration_ms?: number | null;
    }[];
  };
  fork_from_failure: Response<"fork_from_failure"> & { forked_workflow_ids?: string[] };
  list_queues: Response<"list_queues"> & { output: QueueOutput[] };
  get_queue: Response<"get_queue"> & { output: QueueOutput | null };
}

export type ConductorCommand<TType extends ConductorMessageType = ConductorMessageType> =
  ConductorCommandMap[TType];
export type ExecutorResponse<TType extends ConductorMessageType = ConductorMessageType> =
  ExecutorResponseMap[TType];

export function isConductorMessageType(value: unknown): value is ConductorMessageType {
  return conductorMessageTypes.includes(value as ConductorMessageType);
}
