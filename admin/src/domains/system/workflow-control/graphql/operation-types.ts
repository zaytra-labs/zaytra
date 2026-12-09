import type {
  ApiDbosApplication,
  ApiDbosApplicationConnection,
  ApiDbosCommandPayload,
  ApiDbosWorkflow,
  ApiDbosWorkflowAggregate,
  ApiDbosWorkflowCancelInput,
  ApiDbosWorkflowResumeInput,
  ApiDbosWorkflowForkInput,
  ApiDbosExecutorRecoverInput,
} from "@/graphql/types";

export interface ApplicationsData {
  workflowControlQuery: { applications: ApiDbosApplicationConnection };
}
export interface ApplicationData {
  workflowControlQuery: { application: ApiDbosApplication | null };
}
export interface WorkflowData {
  workflowControlQuery: { workflow: ApiDbosWorkflow | null };
}
export interface SummaryData {
  workflowControlQuery: {
    application: {
      pending: ApiDbosWorkflowAggregate[];
      enqueued: ApiDbosWorkflowAggregate[];
      errors: ApiDbosWorkflowAggregate[];
    } | null;
  };
}
export interface CommandData {
  workflowControlMutation: { command: ApiDbosCommandPayload };
}
export type CommandRequest =
  | { kind: "cancel"; input: ApiDbosWorkflowCancelInput }
  | { kind: "resume"; input: ApiDbosWorkflowResumeInput }
  | { kind: "fork"; input: ApiDbosWorkflowForkInput }
  | { kind: "recover"; input: ApiDbosExecutorRecoverInput };
