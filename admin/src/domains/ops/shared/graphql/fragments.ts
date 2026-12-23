import { gql } from "@apollo/client";

/** Lifecycle of an organization or a project; shared by every tenant list and page. */
export const TENANT_STATE_FIELDS = gql`
  fragment TenantStateFields on TenantState {
    organizationId
    projectId
    handle
    lifecycle
    lifecycleGeneration
    effectiveState
    effectiveSuspended
    status
    parentLifecycle
    inheritedSuspension
    ownerUserId
    holds {
      source
      active
      generation
      changedAt
      reason
    }
    deletionRequest {
      requestId
      cutoffAt
      purgeDeadlineAt
      withinRecovery
    }
  }
`;

/** Result of a tenant lifecycle command. `error` carries a refusal. */
export const TENANT_CHANGE_FIELDS = gql`
  fragment TenantChangeFields on TenantChange {
    error
    state
    requestId
    cutoffAt
    purgeDeadlineAt
    lifecycleGeneration
    generation
    active
    effectiveSuspended
  }
`;

export const OPERATIONS_TERM_FIELDS = gql`
  fragment OperationsTermFields on OperationsTerm {
    key
    kind
    unit
    mode
    enabled
    value
  }
`;
