import { gql } from "@apollo/client";
import { COMMAND_FIELDS } from "./fragments";

export const CANCEL_MUTATION = gql`
  mutation WorkflowControlCancel($input: DbosWorkflowCancelInput!) {
    workflowControlMutation {
      command: workflowCancel(input: $input) {
        ...WorkflowControlCommandFields
      }
    }
  }
  ${COMMAND_FIELDS}
`;
export const RESUME_MUTATION = gql`
  mutation WorkflowControlResume($input: DbosWorkflowResumeInput!) {
    workflowControlMutation {
      command: workflowResume(input: $input) {
        ...WorkflowControlCommandFields
      }
    }
  }
  ${COMMAND_FIELDS}
`;
export const FORK_MUTATION = gql`
  mutation WorkflowControlFork($input: DbosWorkflowForkInput!) {
    workflowControlMutation {
      command: workflowFork(input: $input) {
        ...WorkflowControlCommandFields
      }
    }
  }
  ${COMMAND_FIELDS}
`;
export const RECOVER_MUTATION = gql`
  mutation WorkflowControlRecover($input: DbosExecutorRecoverInput!) {
    workflowControlMutation {
      command: executorRecover(input: $input) {
        ...WorkflowControlCommandFields
      }
    }
  }
  ${COMMAND_FIELDS}
`;
