import { defineMessages } from "react-intl";

export const messages = defineMessages({
  title: { id: "admin.system.workflowControl.title", defaultMessage: "Workflow Control" },
  runs: { id: "admin.system.workflowControl.runs", defaultMessage: "Runs" },
  queues: { id: "admin.system.workflowControl.queues", defaultMessage: "Queues" },
  schedules: { id: "admin.system.workflowControl.schedules", defaultMessage: "Schedules" },
  executors: { id: "admin.system.workflowControl.executors", defaultMessage: "Executors" },
  definitions: { id: "admin.system.workflowControl.definitions", defaultMessage: "Definitions" },
  application: {
    id: "admin.system.workflowControl.application",
    defaultMessage: "DBOS application",
  },
  loadMore: { id: "admin.system.workflowControl.loadMore", defaultMessage: "Load more" },
  empty: { id: "admin.system.workflowControl.empty", defaultMessage: "No data available" },
  noApplications: {
    id: "admin.system.workflowControl.noApplications",
    defaultMessage: "No DBOS applications available",
  },
  unavailable: {
    id: "admin.system.workflowControl.unavailable",
    defaultMessage: "No healthy executor is available for control commands.",
  },
  enabled: { id: "admin.system.workflowControl.enabled", defaultMessage: "Enabled" },
  disabled: { id: "admin.system.workflowControl.disabled", defaultMessage: "Disabled" },
  pending: { id: "admin.system.workflowControl.pending", defaultMessage: "Running" },
  enqueued: { id: "admin.system.workflowControl.enqueued", defaultMessage: "Enqueued" },
  errors24: {
    id: "admin.system.workflowControl.errors24",
    defaultMessage: "Errors in the last 24 hours",
  },
  allRuns: {
    id: "admin.system.workflowControl.allRuns",
    defaultMessage: "All runs in the current project",
  },
  summaryError: {
    id: "admin.system.workflowControl.summaryError",
    defaultMessage: "Summary unavailable",
  },
  workflowName: { id: "admin.system.workflowControl.workflowName", defaultMessage: "Workflow" },
  workflowId: { id: "admin.system.workflowControl.workflowId", defaultMessage: "Workflow ID" },
  status: { id: "admin.system.workflowControl.status", defaultMessage: "Status" },
  service: { id: "admin.system.workflowControl.service", defaultMessage: "Service" },
  queueName: { id: "admin.system.workflowControl.queueName", defaultMessage: "Queue" },
  applicationVersion: {
    id: "admin.system.workflowControl.applicationVersion",
    defaultMessage: "Version",
  },
  createdAt: { id: "admin.system.workflowControl.createdAt", defaultMessage: "Created" },
  completedAt: { id: "admin.system.workflowControl.completedAt", defaultMessage: "Completed" },
  recoveryAttempts: {
    id: "admin.system.workflowControl.recoveryAttempts",
    defaultMessage: "Recovery attempts",
  },
  executorId: { id: "admin.system.workflowControl.executorId", defaultMessage: "Executor ID" },
  instance: { id: "admin.system.workflowControl.instance", defaultMessage: "Instance" },
  state: { id: "admin.system.workflowControl.state", defaultMessage: "State" },
  runtime: { id: "admin.system.workflowControl.runtime", defaultMessage: "Runtime" },
  lastHeartbeatAt: {
    id: "admin.system.workflowControl.lastHeartbeatAt",
    defaultMessage: "Last heartbeat",
  },
  registeredAt: { id: "admin.system.workflowControl.registeredAt", defaultMessage: "Registered" },
  workerGroup: { id: "admin.system.workflowControl.workerGroup", defaultMessage: "Worker group" },
  workflowClassName: {
    id: "admin.system.workflowControl.workflowClassName",
    defaultMessage: "Class",
  },
  action: { id: "admin.system.workflowControl.action", defaultMessage: "Action" },
  concurrency: { id: "admin.system.workflowControl.concurrency", defaultMessage: "Concurrency" },
  workerConcurrency: {
    id: "admin.system.workflowControl.workerConcurrency",
    defaultMessage: "Per worker",
  },
  partitionConcurrency: {
    id: "admin.system.workflowControl.partitionConcurrency",
    defaultMessage: "Per partition",
  },
  partitionWorkerConcurrency: {
    id: "admin.system.workflowControl.partitionWorkerConcurrency",
    defaultMessage: "Per partition / worker",
  },
  rateLimit: { id: "admin.system.workflowControl.rateLimit", defaultMessage: "Rate limit" },
  partitionRateLimit: {
    id: "admin.system.workflowControl.partitionRateLimit",
    defaultMessage: "Partition rate limit",
  },
  cronExpression: {
    id: "admin.system.workflowControl.cronExpression",
    defaultMessage: "Cron expression",
  },
  timezone: { id: "admin.system.workflowControl.timezone", defaultMessage: "Timezone" },
  lastFiredAt: { id: "admin.system.workflowControl.lastFiredAt", defaultMessage: "Last fired" },
  name: { id: "admin.system.workflowControl.name", defaultMessage: "Name" },
  recover: { id: "admin.system.workflowControl.recover", defaultMessage: "Request recovery" },
  cancel: { id: "admin.system.workflowControl.cancel", defaultMessage: "Cancel workflow" },
  resume: { id: "admin.system.workflowControl.resume", defaultMessage: "Resume workflow" },
  fork: { id: "admin.system.workflowControl.fork", defaultMessage: "Fork workflow" },
  close: { id: "admin.system.workflowControl.close", defaultMessage: "Close" },
  submit: { id: "admin.system.workflowControl.submit", defaultMessage: "Send command" },
  comment: { id: "admin.system.workflowControl.comment", defaultMessage: "Comment (optional)" },
  startStep: { id: "admin.system.workflowControl.startStep", defaultMessage: "Start step" },
  newWorkflowId: {
    id: "admin.system.workflowControl.newWorkflowId",
    defaultMessage: "New workflow ID (optional)",
  },
  cancelChildren: {
    id: "admin.system.workflowControl.cancelChildren",
    defaultMessage: "Also cancel child workflows",
  },
  queuePartitionKey: {
    id: "admin.system.workflowControl.queuePartitionKey",
    defaultMessage: "Queue partition key (optional)",
  },
  optionalQueue: {
    id: "admin.system.workflowControl.optionalQueue",
    defaultMessage: "Queue (optional)",
  },
  optionalVersion: {
    id: "admin.system.workflowControl.optionalVersion",
    defaultMessage: "Application version (optional)",
  },
  forkInfo: {
    id: "admin.system.workflowControl.forkInfo",
    defaultMessage:
      "Creates a new execution from the selected step. Earlier completed steps are copied; the original execution is retained.",
  },
  cancelInfo: {
    id: "admin.system.workflowControl.cancelInfo",
    defaultMessage:
      "Requests cancellation of this execution. The observed status may update later.",
  },
  resumeInfo: {
    id: "admin.system.workflowControl.resumeInfo",
    defaultMessage: "Requests resumption from the last completed checkpoint.",
  },
  recoverInfo: {
    id: "admin.system.workflowControl.recoverInfo",
    defaultMessage:
      "Requests recovery for this exact executor incarnation. A successful reply does not mean all workflows have finished recovery.",
  },
  commandSuccess: {
    id: "admin.system.workflowControl.commandSuccess",
    defaultMessage: "Executor replied successfully. DBOS state is read directly.",
  },
  commandFailed: {
    id: "admin.system.workflowControl.commandFailed",
    defaultMessage: "The command was not successful.",
  },
  transportError: {
    id: "admin.system.workflowControl.transportError",
    defaultMessage:
      "No confirmed executor reply. The command may have taken effect. Refresh DBOS state before sending a new command. It will not be retried automatically.",
  },
  noExecutor: {
    id: "admin.system.workflowControl.noExecutor",
    defaultMessage: "No healthy compatible executor is available.",
  },
  newRun: { id: "admin.system.workflowControl.newRun", defaultMessage: "New workflow ID" },
  steps: { id: "admin.system.workflowControl.steps", defaultMessage: "Steps" },
  pipeline: { id: "admin.system.workflowControl.pipeline", defaultMessage: "Pipeline" },
  completed: { id: "admin.system.workflowControl.completed", defaultMessage: "Completed" },
  running: { id: "admin.system.workflowControl.running", defaultMessage: "Running" },
  failed: { id: "admin.system.workflowControl.failed", defaultMessage: "Failed" },
  cancelled: { id: "admin.system.workflowControl.cancelled", defaultMessage: "Cancelled" },
  waiting: { id: "admin.system.workflowControl.waiting", defaultMessage: "Waiting" },
  workflowActive: {
    id: "admin.system.workflowControl.workflowActive",
    defaultMessage: "Workflow active",
  },
  waitingForNextStep: {
    id: "admin.system.workflowControl.waitingForNextStep",
    defaultMessage: "Waiting for the next durable step",
  },
  notStarted: { id: "admin.system.workflowControl.notStarted", defaultMessage: "Not started" },
  live: { id: "admin.system.workflowControl.live", defaultMessage: "Live" },
  observedSteps: {
    id: "admin.system.workflowControl.observedSteps",
    defaultMessage:
      "Shows durable steps observed by DBOS. Future dynamic steps appear as they start.",
  },
  data: { id: "admin.system.workflowControl.data", defaultMessage: "Input / Output / Error" },
  parent: { id: "admin.system.workflowControl.parent", defaultMessage: "Parent workflow" },
  forkedFrom: { id: "admin.system.workflowControl.forkedFrom", defaultMessage: "Forked from" },
  notFound: {
    id: "admin.system.workflowControl.notFound",
    defaultMessage: "Workflow not found or not accessible",
  },
  step: { id: "admin.system.workflowControl.step", defaultMessage: "Step" },
  startedAt: { id: "admin.system.workflowControl.startedAt", defaultMessage: "Started" },
  output: { id: "admin.system.workflowControl.output", defaultMessage: "Output" },
  input: { id: "admin.system.workflowControl.input", defaultMessage: "Input" },
  error: { id: "admin.system.workflowControl.error", defaultMessage: "Error" },
  details: { id: "admin.system.workflowControl.details", defaultMessage: "Details" },
  required: { id: "admin.system.workflowControl.required", defaultMessage: "Select a step" },
  unobservedFork: {
    id: "admin.system.workflowControl.unobservedFork",
    defaultMessage: "Use this ID to open or search for the new workflow.",
  },
  fetchError: {
    id: "admin.system.workflowControl.fetchError",
    defaultMessage: "Could not load data",
  },
});
