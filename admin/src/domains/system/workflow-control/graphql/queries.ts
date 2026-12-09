import { gql } from "@apollo/client";
import { APPLICATION_FIELDS, WORKFLOW_FIELDS } from "./fragments";

export const APPLICATION_QUERY = gql`
  query WorkflowControlApplication($id: ID!) {
    workflowControlQuery {
      application(id: $id) {
        ...WorkflowControlApplicationFields
      }
    }
  }
  ${APPLICATION_FIELDS}
`;

export const APPLICATIONS_QUERY = gql`
  query WorkflowControlApplications($after: String) {
    workflowControlQuery {
      applications(first: 100, after: $after) {
        edges {
          node {
            ...WorkflowControlApplicationFields
          }
        }
        pageInfo {
          hasNextPage
          hasPreviousPage
          startCursor
          endCursor
        }
        totalCount
      }
    }
  }
  ${APPLICATION_FIELDS}
`;
export const WORKFLOWS_QUERY = gql`
  query WorkflowControlWorkflows(
    $id: ID!
    $first: Int
    $after: String
    $last: Int
    $before: String
    $where: DbosWorkflowWhereInput
    $orderBy: [DbosWorkflowOrderByInput!]
  ) {
    workflowControlQuery {
      application(id: $id) {
        id
        workflows(
          first: $first
          after: $after
          last: $last
          before: $before
          where: $where
          orderBy: $orderBy
        ) {
          edges {
            node {
              ...WorkflowControlWorkflowFields
            }
          }
          pageInfo {
            hasNextPage
            hasPreviousPage
            startCursor
            endCursor
          }
          totalCount
        }
      }
    }
  }
  ${WORKFLOW_FIELDS}
`;
export const EXECUTORS_QUERY = gql`
  query WorkflowControlExecutors(
    $id: ID!
    $first: Int
    $after: String
    $last: Int
    $before: String
    $where: DbosExecutorWhereInput
    $orderBy: [DbosExecutorOrderByInput!]
  ) {
    workflowControlQuery {
      application(id: $id) {
        id
        executors(
          first: $first
          after: $after
          last: $last
          before: $before
          where: $where
          orderBy: $orderBy
        ) {
          edges {
            node {
              id
              executorId
              instance
              state
              runtime
              applicationVersion
              registeredAt
              lastHeartbeatAt
              disconnectedAt
              retiredAt
            }
          }
          pageInfo {
            hasNextPage
            hasPreviousPage
            startCursor
            endCursor
          }
          totalCount
        }
      }
    }
  }
`;
export const DEFINITIONS_QUERY = gql`
  query WorkflowControlDefinitions(
    $id: ID!
    $first: Int
    $after: String
    $last: Int
    $before: String
    $where: DbosWorkflowDefinitionWhereInput
    $orderBy: [DbosWorkflowDefinitionOrderByInput!]
  ) {
    workflowControlQuery {
      application(id: $id) {
        id
        workflowDefinitions(
          first: $first
          after: $after
          last: $last
          before: $before
          where: $where
          orderBy: $orderBy
        ) {
          edges {
            node {
              service
              workflowName
              workflowClassName
              applicationVersion
              workerGroup
              queueName
            }
          }
          pageInfo {
            hasNextPage
            hasPreviousPage
            startCursor
            endCursor
          }
          totalCount
        }
      }
    }
  }
`;
export const QUEUES_QUERY = gql`
  query WorkflowControlQueues($id: ID!) {
    workflowControlQuery {
      application(id: $id) {
        id
        queues {
          name
          concurrency
          workerConcurrency
          partitionConcurrency
          partitionWorkerConcurrency
          priorityEnabled
          partitioned
          pollingIntervalSeconds
          rateLimit {
            limitPerPeriod
            periodSeconds
          }
          partitionRateLimit {
            limitPerPeriod
            periodSeconds
          }
        }
      }
    }
  }
`;
export const SCHEDULES_QUERY = gql`
  query WorkflowControlSchedules($id: ID!) {
    workflowControlQuery {
      application(id: $id) {
        id
        schedules {
          id
          name
          workflowName
          cronExpression
          status
          timezone
          lastFiredAt
          queueName
        }
      }
    }
  }
`;
export const SUMMARY_QUERY = gql`
  query WorkflowControlSummary($id: ID!, $from: DateTime!, $to: DateTime!) {
    workflowControlQuery {
      application(id: $id) {
        id
        pending: workflowAggregates(input: { where: { status: { _eq: "PENDING" } } }) {
          count
        }
        enqueued: workflowAggregates(input: { where: { status: { _eq: "ENQUEUED" } } }) {
          count
        }
        errors: workflowAggregates(
          input: { where: { status: { _eq: "ERROR" }, completedAt: { _gte: $from, _lte: $to } } }
        ) {
          count
        }
      }
    }
  }
`;
export const WORKFLOW_QUERY = gql`
  query WorkflowControlWorkflow($id: ID!) {
    workflowControlQuery {
      workflow(id: $id) {
        ...WorkflowControlWorkflowFields
        input
        output
        error
        deadlineAt
        delayUntil
        dequeuedAt
        priority
        application {
          ...WorkflowControlApplicationFields
        }
        parent {
          id
          workflowId
        }
        forkedFrom {
          id
          workflowId
        }
      }
    }
  }
  ${WORKFLOW_FIELDS}
  ${APPLICATION_FIELDS}
`;
export const STEPS_QUERY = gql`
  query WorkflowControlSteps($id: ID!, $after: String) {
    workflowControlQuery {
      workflow(id: $id) {
        id
        steps(first: 100, after: $after, includeOutput: true) {
          edges {
            node {
              functionId
              name
              startedAt
              completedAt
              output
              error
              childWorkflow {
                id
                workflowId
              }
            }
          }
          pageInfo {
            hasNextPage
            hasPreviousPage
            startCursor
            endCursor
          }
          totalCount
        }
      }
    }
  }
`;
export const VERSIONS_QUERY = gql`
  query WorkflowControlVersions($id: ID!) {
    workflowControlQuery {
      application(id: $id) {
        id
        versions {
          id
          name
        }
      }
    }
  }
`;
