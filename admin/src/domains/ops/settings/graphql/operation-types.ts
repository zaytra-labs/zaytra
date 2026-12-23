import type {
  OpsInstanceNoticeState,
  OpsInstanceSettingsState,
  OpsMutationScheduleInstanceNoticeArgs,
  OpsMutationSetInstanceLimitsArgs,
  OpsMutationSetMaintenanceArgs,
  OpsMutationUpdateInstanceSettingsArgs,
  OpsOperationsState,
} from "@/graphql/ops-types";

export interface InstanceSettingsQueryData {
  instanceSettings: OpsInstanceSettingsState;
}

export interface InstanceNoticesQueryData {
  instanceNotices: OpsInstanceNoticeState[];
}

export interface InstanceLimitsQueryData {
  entitlementState: Pick<OpsOperationsState, "catalog" | "services">;
}

export interface UpdateInstanceSettingsMutationData {
  updateInstanceSettings: number;
}
export type UpdateInstanceSettingsMutationVariables = OpsMutationUpdateInstanceSettingsArgs;

export interface SetMaintenanceMutationData {
  setMaintenance: number;
}
export type SetMaintenanceMutationVariables = OpsMutationSetMaintenanceArgs;

export interface ScheduleInstanceNoticeMutationData {
  scheduleInstanceNotice: string;
}
export type ScheduleInstanceNoticeMutationVariables = OpsMutationScheduleInstanceNoticeArgs;

export interface SetInstanceLimitsMutationData {
  setInstanceLimits: boolean;
}
export type SetInstanceLimitsMutationVariables = OpsMutationSetInstanceLimitsArgs;

export interface TestSystemMailMutationData {
  testSystemMail: boolean;
}
