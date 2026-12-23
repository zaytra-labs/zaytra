import type {
  OpsAssignment,
  OpsMutationCancelOperatorInvitationArgs,
  OpsMutationInviteOperatorArgs,
  OpsMutationRevokeOperatorArgs,
  OpsMutationSetPlatformUserBlockedArgs,
  OpsQueryOperatorsArgs,
} from "@/graphql/ops-types";

export interface OperatorsQueryData {
  operators: OpsAssignment[];
}
export type OperatorsQueryVariables = OpsQueryOperatorsArgs;

export interface InviteOperatorMutationData {
  inviteOperator: boolean;
}
export type InviteOperatorMutationVariables = OpsMutationInviteOperatorArgs;

export interface CancelOperatorInvitationMutationData {
  cancelOperatorInvitation: boolean;
}
export type CancelOperatorInvitationMutationVariables = OpsMutationCancelOperatorInvitationArgs;

export interface RevokeOperatorMutationData {
  revokeOperator: boolean;
}
export type RevokeOperatorMutationVariables = OpsMutationRevokeOperatorArgs;

export interface SetPlatformUserBlockedMutationData {
  setPlatformUserBlocked: boolean;
}
export type SetPlatformUserBlockedMutationVariables = OpsMutationSetPlatformUserBlockedArgs;
