import { gql } from "@apollo/client";
import { TENANT_CHANGE_FIELDS } from "../../shared/graphql";

export const SET_HOLD_MUTATION = gql`
  ${TENANT_CHANGE_FIELDS}
  mutation SetHold($organizationId: ID!, $projectId: ID, $reason: String!, $commandKey: String!) {
    setHold(
      organizationId: $organizationId
      projectId: $projectId
      reason: $reason
      commandKey: $commandKey
    ) {
      ...TenantChangeFields
    }
  }
`;

export const CLEAR_HOLD_MUTATION = gql`
  ${TENANT_CHANGE_FIELDS}
  mutation ClearHold($organizationId: ID!, $projectId: ID, $reason: String!, $commandKey: String!) {
    clearHold(
      organizationId: $organizationId
      projectId: $projectId
      reason: $reason
      commandKey: $commandKey
    ) {
      ...TenantChangeFields
    }
  }
`;

export const REQUEST_DELETION_MUTATION = gql`
  ${TENANT_CHANGE_FIELDS}
  mutation RequestTenantDeletion($organizationId: ID!, $handle: String!, $commandKey: String!) {
    requestDeletion(organizationId: $organizationId, handle: $handle, commandKey: $commandKey) {
      ...TenantChangeFields
    }
  }
`;

export const RESTORE_TENANT_MUTATION = gql`
  ${TENANT_CHANGE_FIELDS}
  mutation RestoreTenant($organizationId: ID!, $requestId: ID!, $commandKey: String!) {
    restoreTenant(organizationId: $organizationId, requestId: $requestId, commandKey: $commandKey) {
      ...TenantChangeFields
    }
  }
`;

export const INITIATE_OWNERSHIP_MUTATION = gql`
  mutation InitiateOwnership($organizationId: ID!, $recipientId: ID!, $commandKey: String!) {
    initiateOwnership(
      organizationId: $organizationId
      recipientId: $recipientId
      commandKey: $commandKey
    )
  }
`;

export const APPLY_ENTITLEMENTS_MUTATION = gql`
  mutation ApplyEntitlements(
    $organizationId: ID!
    $commandKey: String!
    $profileCode: String!
    $overrides: [OperationsOverrideInput!]!
    $effectiveAt: String
    $replacePending: Boolean
    $reason: String!
  ) {
    applyEntitlements(
      organizationId: $organizationId
      commandKey: $commandKey
      profileCode: $profileCode
      overrides: $overrides
      effectiveAt: $effectiveAt
      replacePending: $replacePending
      reason: $reason
    )
  }
`;

export const RETRY_SNAPSHOTS_MUTATION = gql`
  mutation RetrySnapshots {
    retrySnapshots
  }
`;
