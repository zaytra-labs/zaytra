import { gql } from "@apollo/client";

export const APPLICATION_FIELDS = gql`
  fragment WorkflowControlApplicationFields on DbosApplication {
    id
    name
    environment
    enabled
    executorTimeoutSeconds
    controlAvailable
  }
`;
export const WORKFLOW_FIELDS = gql`
  fragment WorkflowControlWorkflowFields on DbosWorkflow {
    id
    workflowId
    workflowName
    workflowClassName
    service
    status
    queueName
    applicationVersion
    executorId
    recoveryAttempts
    createdAt
    completedAt
  }
`;
export const COMMAND_FIELDS = gql`
  fragment WorkflowControlCommandFields on DbosCommandPayload {
    success
    result
    newWorkflowId
    userErrors {
      field
      message
      code
    }
  }
`;
