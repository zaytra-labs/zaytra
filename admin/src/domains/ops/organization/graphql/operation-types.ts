import type {
  OpsMutationApplyEntitlementsArgs,
  OpsMutationClearHoldArgs,
  OpsMutationInitiateOwnershipArgs,
  OpsMutationRequestDeletionArgs,
  OpsMutationRestoreTenantArgs,
  OpsMutationSetHoldArgs,
  OpsOperationsState,
  OpsTenantChange,
  OpsTenantStates,
} from "@/graphql/ops-types";

export interface OrganizationStateQueryData {
  organizationStates: Pick<OpsTenantStates, "items">;
}
export interface OrganizationStateQueryVariables {
  organizationId: string;
}

export interface OrganizationProjectsQueryData {
  projectStates: OpsTenantStates;
}
export interface OrganizationProjectsQueryVariables {
  organizationId: string;
  cursor?: string | null;
}

export interface OrganizationEntitlementsQueryData {
  entitlementState: OpsOperationsState;
}
export interface OrganizationEntitlementsQueryVariables {
  organizationId: string;
}

export interface SetHoldMutationData {
  setHold: OpsTenantChange;
}
export type SetHoldMutationVariables = OpsMutationSetHoldArgs;

export interface ClearHoldMutationData {
  clearHold: OpsTenantChange;
}
export type ClearHoldMutationVariables = OpsMutationClearHoldArgs;

export interface RequestDeletionMutationData {
  requestDeletion: OpsTenantChange;
}
export type RequestDeletionMutationVariables = Omit<OpsMutationRequestDeletionArgs, "projectId">;

export interface RestoreTenantMutationData {
  restoreTenant: OpsTenantChange;
}
export type RestoreTenantMutationVariables = Omit<OpsMutationRestoreTenantArgs, "projectId">;

export interface InitiateOwnershipMutationData {
  initiateOwnership: string;
}
export type InitiateOwnershipMutationVariables = OpsMutationInitiateOwnershipArgs;

export interface ApplyEntitlementsMutationData {
  applyEntitlements: string;
}
export type ApplyEntitlementsMutationVariables = OpsMutationApplyEntitlementsArgs;

export interface RetrySnapshotsMutationData {
  retrySnapshots: boolean;
}
