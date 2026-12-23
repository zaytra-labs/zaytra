import type {
  OpsDirectoryEntry,
  OpsMutationInviteOwnerArgs,
  OpsQueryOrganizationDirectoryArgs,
  OpsQueryOrganizationStatesArgs,
  OpsTenantStates,
} from "@/graphql/ops-types";

export interface OrganizationDirectoryQueryData {
  organizationDirectory: OpsDirectoryEntry[];
}
export type OrganizationDirectoryQueryVariables = OpsQueryOrganizationDirectoryArgs;

export interface OrganizationStatesQueryData {
  organizationStates: OpsTenantStates;
}
export type OrganizationStatesQueryVariables = Pick<
  OpsQueryOrganizationStatesArgs,
  "cursor" | "limit"
>;

export interface InviteOwnerMutationData {
  inviteOwner: string;
}
export type InviteOwnerMutationVariables = OpsMutationInviteOwnerArgs;
