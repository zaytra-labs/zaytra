import type { SortFieldMapping } from "@/hooks";
import {
  DbosWorkflowOrderField,
  DbosExecutorOrderField,
  DbosWorkflowDefinitionOrderField,
} from "@/graphql/types";
import type {
  ApiDbosWorkflowWhereInput,
  ApiDbosExecutorWhereInput,
  ApiDbosWorkflowDefinitionWhereInput,
} from "@/graphql/types";
import { FilterType, stringOperators, dateOperators } from "@/layouts/filters";
import type { IFilterSchema } from "@/layouts/filters/core/types";
import { messages } from "../messages";

const stringFilter = (
  key: string,
  field: keyof typeof messages,
  context: "run" | "executor" | "definition",
): IFilterSchema => ({
  key,
  type: FilterType.String,
  operators: stringOperators,
  payloadKey: field,
  description: `admin.system.workflowControl.filterSchema.${context}.${key}`,
});
export const workflowFilters: IFilterSchema[] = [
  ...(
    [
      ["status", "status"],
      ["service", "service"],
      ["queue_name", "queueName"],
      ["application_version", "applicationVersion"],
      ["executor", "executorId"],
    ] as const
  ).map(([key, field]) => stringFilter(key, field, "run")),
  {
    key: "date_created",
    description: "admin.system.workflowControl.filterSchema.run.date_created",
    type: FilterType.Date,
    operators: dateOperators,
    payloadKey: "createdAt",
  },
];
export const workflowSort: SortFieldMapping<DbosWorkflowOrderField> = {
  workflowName: DbosWorkflowOrderField.WorkflowName,
  workflowId: DbosWorkflowOrderField.WorkflowId,
  status: DbosWorkflowOrderField.Status,
  service: DbosWorkflowOrderField.Service,
  queueName: DbosWorkflowOrderField.QueueName,
  applicationVersion: DbosWorkflowOrderField.ApplicationVersion,
  createdAt: DbosWorkflowOrderField.CreatedAt,
  completedAt: DbosWorkflowOrderField.CompletedAt,
  recoveryAttempts: DbosWorkflowOrderField.RecoveryAttempts,
};
export const workflowSearch = (search: string): ApiDbosWorkflowWhereInput => ({
  _or: [{ workflowName: { _containsi: search } }, { workflowId: { _containsi: search } }],
});
export const executorFilters = [
  stringFilter("instance", "instance", "executor"),
  stringFilter("application_version", "applicationVersion", "executor"),
];
export const executorSort: SortFieldMapping<DbosExecutorOrderField> = {
  instance: DbosExecutorOrderField.Instance,
  executorId: DbosExecutorOrderField.ExecutorId,
  state: DbosExecutorOrderField.State,
  runtime: DbosExecutorOrderField.Runtime,
  applicationVersion: DbosExecutorOrderField.ApplicationVersion,
  lastHeartbeatAt: DbosExecutorOrderField.LastHeartbeatAt,
};
export const executorSearch = (search: string): ApiDbosExecutorWhereInput => ({
  _or: [{ instance: { _containsi: search } }, { executorId: { _containsi: search } }],
});
export const definitionFilters = [
  stringFilter("service", "service", "definition"),
  stringFilter("application_version", "applicationVersion", "definition"),
  stringFilter("queue_name", "queueName", "definition"),
];
export const definitionSort: SortFieldMapping<DbosWorkflowDefinitionOrderField> = {
  workflowName: DbosWorkflowDefinitionOrderField.WorkflowName,
  workflowClassName: DbosWorkflowDefinitionOrderField.WorkflowClassName,
  service: DbosWorkflowDefinitionOrderField.Service,
  applicationVersion: DbosWorkflowDefinitionOrderField.ApplicationVersion,
  workerGroup: DbosWorkflowDefinitionOrderField.WorkerGroup,
  queueName: DbosWorkflowDefinitionOrderField.QueueName,
};
export const definitionSearch = (search: string): ApiDbosWorkflowDefinitionWhereInput => ({
  workflowName: { _containsi: search },
});
