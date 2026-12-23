export { INSTANCE_LIMITS_QUERY, INSTANCE_NOTICES_QUERY, INSTANCE_SETTINGS_QUERY } from "./queries";
export {
  SCHEDULE_INSTANCE_NOTICE_MUTATION,
  SET_INSTANCE_LIMITS_MUTATION,
  SET_MAINTENANCE_MUTATION,
  TEST_SYSTEM_MAIL_MUTATION,
  UPDATE_INSTANCE_SETTINGS_MUTATION,
} from "./mutations";
export type {
  InstanceLimitsQueryData,
  InstanceNoticesQueryData,
  InstanceSettingsQueryData,
  ScheduleInstanceNoticeMutationData,
  ScheduleInstanceNoticeMutationVariables,
  SetInstanceLimitsMutationData,
  SetInstanceLimitsMutationVariables,
  SetMaintenanceMutationData,
  SetMaintenanceMutationVariables,
  TestSystemMailMutationData,
  UpdateInstanceSettingsMutationData,
  UpdateInstanceSettingsMutationVariables,
} from "./operation-types";
