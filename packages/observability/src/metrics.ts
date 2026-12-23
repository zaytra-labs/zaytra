import {
  HTTP_DURATION_BUCKETS,
  WORKFLOW_DURATION_BUCKETS,
  PROVIDER_DURATION_BUCKETS,
} from "./contracts.js";
import type { MetricRegistry } from "./registry.js";

export function createMetrics({ counter, gauge, histogram }: MetricRegistry) {
  const workflowTerminal = counter<"service" | "workflow" | "outcome">({
    name: "zaytra_workflow_terminal_total",
    help: "Workflow outcomes successfully persisted by this executor, excluding replay.",
    labelNames: ["service", "workflow", "outcome"],
  });
  const workflowReplay = counter<"service" | "workflow">({
    name: "zaytra_workflow_replayed_total",
    help: "Recorded workflow outcomes adopted by a non-owning execution.",
    labelNames: ["service", "workflow"],
  });
  const runtimeInfo = gauge<"role" | "version" | "commit">({
    name: "zaytra_runtime_info",
    help: "Immutable build information for this Zaytra runtime.",
    labelNames: ["role", "version", "commit"],
  });

  const runtimeReady = gauge<"role">({
    name: "zaytra_runtime_ready",
    help: "Whether the runtime role is ready to receive assigned work.",
    labelNames: ["role"],
  });

  const httpRequests = counter<
    "service" | "surface" | "operation" | "method" | "status_class" | "outcome"
  >({
    name: "zaytra_http_server_requests_total",
    help: "Completed inbound HTTP requests by bounded operation and outcome.",
    labelNames: ["service", "surface", "operation", "method", "status_class", "outcome"],
  });

  const httpRequestDuration = histogram<"service" | "surface" | "operation" | "method" | "outcome">(
    {
      name: "zaytra_http_server_request_duration_seconds",
      help: "Inbound HTTP request duration in seconds.",
      labelNames: ["service", "surface", "operation", "method", "outcome"],
      buckets: [...HTTP_DURATION_BUCKETS],
    },
  );

  const httpActiveRequests = gauge<"service" | "surface">({
    name: "zaytra_http_server_active_requests",
    help: "Currently active inbound HTTP requests.",
    labelNames: ["service", "surface"],
  });

  const graphqlOperations = counter<"surface" | "operation" | "type" | "outcome">({
    name: "zaytra_graphql_operations_total",
    help: "Completed GraphQL operations labelled by root schema field.",
    labelNames: ["surface", "operation", "type", "outcome"],
  });

  const graphqlOperationDuration = histogram<"surface" | "operation" | "type" | "outcome">({
    name: "zaytra_graphql_operation_duration_seconds",
    help: "GraphQL operation duration in seconds.",
    labelNames: ["surface", "operation", "type", "outcome"],
    buckets: [...HTTP_DURATION_BUCKETS],
  });

  const graphqlResolverErrors = counter<"service" | "surface" | "error_code">({
    name: "zaytra_graphql_resolver_errors_total",
    help: "Unexpected GraphQL resolver errors by bounded code.",
    labelNames: ["service", "surface", "error_code"],
  });

  const graphqlUnknownOperations = counter<"surface">({
    name: "zaytra_graphql_unknown_operations_total",
    help: "GraphQL requests whose executed operation could not be resolved from the document.",
    labelNames: ["surface"],
  });

  const brokerRequests = counter<"source_service" | "target_service" | "operation" | "outcome">({
    name: "zaytra_broker_requests_total",
    help: "Completed broker requests by bounded operation and outcome.",
    labelNames: ["source_service", "target_service", "operation", "outcome"],
  });

  const brokerRequestDuration = histogram<
    "source_service" | "target_service" | "operation" | "outcome"
  >({
    name: "zaytra_broker_request_duration_seconds",
    help: "Broker request duration in seconds.",
    labelNames: ["source_service", "target_service", "operation", "outcome"],
    buckets: [...HTTP_DURATION_BUCKETS],
  });

  const brokerActiveRequests = gauge<"source_service" | "target_service">({
    name: "zaytra_broker_active_requests",
    help: "Currently active broker requests.",
    labelNames: ["source_service", "target_service"],
  });

  const dependencyRequests = counter<"service" | "dependency" | "operation" | "outcome">({
    name: "zaytra_dependency_requests_total",
    help: "Completed external dependency requests by bounded operation and outcome.",
    labelNames: ["service", "dependency", "operation", "outcome"],
  });

  const dependencyRequestDuration = histogram<"service" | "dependency" | "operation" | "outcome">({
    name: "zaytra_dependency_request_duration_seconds",
    help: "External dependency request duration in seconds.",
    labelNames: ["service", "dependency", "operation", "outcome"],
    buckets: [...PROVIDER_DURATION_BUCKETS],
  });

  const workflowStarted = counter<"service" | "workflow">({
    name: "zaytra_workflow_started_total",
    help: "Workflow execution attempts started on this executor.",
    labelNames: ["service", "workflow"],
  });

  const workflowCompleted = counter<"service" | "workflow" | "outcome">({
    name: "zaytra_workflow_completed_total",
    help: "Workflow execution attempts completed on this executor by outcome.",
    labelNames: ["service", "workflow", "outcome"],
  });

  const workflowDuration = histogram<"service" | "workflow" | "outcome">({
    name: "zaytra_workflow_duration_seconds",
    help: "Workflow execution attempt duration in seconds, including compensation.",
    labelNames: ["service", "workflow", "outcome"],
    buckets: [...WORKFLOW_DURATION_BUCKETS],
  });

  const workflowActive = gauge<"service" | "workflow">({
    name: "zaytra_workflow_active",
    help: "Currently executing workflow attempts on this executor.",
    labelNames: ["service", "workflow"],
  });

  const workflowQueueDepth = gauge<"queue">({
    name: "zaytra_workflow_queue_depth",
    help: "ENQUEUED workflows across applications in the shared DBOS database.",
    labelNames: ["queue"],
  });

  const workflowQueueOldestAge = gauge<"queue">({
    name: "zaytra_workflow_queue_oldest_age_seconds",
    help: "Age since creation of the oldest ENQUEUED workflow, sampled at collector refresh.",
    labelNames: ["queue"],
  });

  const workflowStepAttempts = counter<"service" | "workflow" | "step" | "outcome">({
    name: "zaytra_workflow_step_attempts_total",
    help: "Durable workflow step attempts by bounded outcome.",
    labelNames: ["service", "workflow", "step", "outcome"],
  });

  const workflowStepDuration = histogram<"service" | "workflow" | "step" | "outcome">({
    name: "zaytra_workflow_step_duration_seconds",
    help: "Durable workflow step duration in seconds.",
    labelNames: ["service", "workflow", "step", "outcome"],
    buckets: [...WORKFLOW_DURATION_BUCKETS],
  });

  const iamAuditAppends = counter<"phase" | "outcome">({
    name: "zaytra_iam_audit_append_total",
    help: "IAM security records by phase. system_error means that Audit did not confirm the record.",
    labelNames: ["phase", "outcome"],
  });

  const iamUnrecordedRevocations = counter({
    name: "zaytra_iam_unrecorded_revocations_total",
    help: "Sessions or tokens revoked while the security journal was unavailable.",
  });

  const eventsHealthTimestamp = gauge({
    name: "zaytra_events_health_timestamp_seconds",
    help: "Unix timestamp of the latest event log snapshot.",
  });

  const eventsOldestUnfinished = gauge<"kind">({
    name: "zaytra_events_oldest_unfinished_seconds",
    help: "Age of the oldest event without an outcome: all events or Audit facts only.",
    labelNames: ["kind"],
  });

  const eventsStale = gauge<"state">({
    name: "zaytra_events_stale",
    help: "Events held in a state longer than its limit.",
    labelNames: ["state"],
  });

  const eventsFullWindows = gauge({
    name: "zaytra_events_full_windows",
    help: "Scopes with waiting events and a full delivery window.",
  });

  const eventsAuditFailed = gauge({
    name: "zaytra_events_audit_failed",
    help: "Audit facts whose delivery failed finally.",
  });

  const eventsUnknownOutcomes = gauge({
    name: "zaytra_events_unknown_outcomes",
    help: "Dead letters whose handler outcome is unknown.",
  });

  const collectorLastSuccess = gauge<"service" | "operation">({
    name: "zaytra_observability_collector_last_success_timestamp_seconds",
    help: "Unix timestamp of the latest successful background collector refresh.",
    labelNames: ["service", "operation"],
  });

  const collectorErrors = counter<"service" | "operation" | "error_code">({
    name: "zaytra_observability_collector_errors_total",
    help: "Background collector refresh failures by bounded error code.",
    labelNames: ["service", "operation", "error_code"],
  });

  return {
    workflowTerminal,
    workflowReplay,
    runtimeInfo,
    runtimeReady,
    httpRequests,
    httpRequestDuration,
    httpActiveRequests,
    graphqlOperations,
    graphqlOperationDuration,
    graphqlResolverErrors,
    graphqlUnknownOperations,
    brokerRequests,
    brokerRequestDuration,
    brokerActiveRequests,
    dependencyRequests,
    dependencyRequestDuration,
    workflowStarted,
    workflowCompleted,
    workflowDuration,
    workflowActive,
    workflowQueueDepth,
    workflowQueueOldestAge,
    workflowStepAttempts,
    workflowStepDuration,
    iamAuditAppends,
    iamUnrecordedRevocations,
    eventsHealthTimestamp,
    eventsOldestUnfinished,
    eventsStale,
    eventsFullWindows,
    eventsAuditFailed,
    eventsUnknownOutcomes,
    collectorLastSuccess,
    collectorErrors,
  };
}
export type Metrics = ReturnType<typeof createMetrics>;
