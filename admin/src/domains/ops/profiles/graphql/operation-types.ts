import type {
  OpsMutationPublishProfileArgs,
  OpsMutationSaveProfileArgs,
  OpsOperationsLimit,
  OpsOperationsProfile,
} from "@/graphql/ops-types";

export interface EntitlementProfilesQueryData {
  entitlementProfiles: OpsOperationsProfile[];
}

export interface LimitCatalogQueryData {
  entitlementState: { catalog: OpsOperationsLimit[] };
}

export interface SaveProfileMutationData {
  saveProfile: boolean;
}
export type SaveProfileMutationVariables = OpsMutationSaveProfileArgs;

export interface PublishProfileMutationData {
  publishProfile: boolean;
}
export type PublishProfileMutationVariables = OpsMutationPublishProfileArgs;
