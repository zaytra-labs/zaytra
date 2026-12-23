import { gql } from "@apollo/client";

export const UPDATE_INSTANCE_SETTINGS_MUTATION = gql`
  mutation UpdateInstanceSettings($commandKey: String!, $settings: InstanceSettingsInput!) {
    updateInstanceSettings(commandKey: $commandKey, settings: $settings)
  }
`;

export const SET_MAINTENANCE_MUTATION = gql`
  mutation SetMaintenance($commandKey: String!, $maintenance: Boolean!, $banner: String!) {
    setMaintenance(commandKey: $commandKey, maintenance: $maintenance, banner: $banner)
  }
`;

export const SCHEDULE_INSTANCE_NOTICE_MUTATION = gql`
  mutation ScheduleInstanceNotice(
    $commandKey: String!
    $subject: String!
    $text: String!
    $sendAt: String!
  ) {
    scheduleInstanceNotice(commandKey: $commandKey, subject: $subject, text: $text, sendAt: $sendAt)
  }
`;

export const SET_INSTANCE_LIMITS_MUTATION = gql`
  mutation SetInstanceLimits($commandKey: String!, $terms: [OperationsTermInput!]!) {
    setInstanceLimits(commandKey: $commandKey, terms: $terms)
  }
`;

export const TEST_SYSTEM_MAIL_MUTATION = gql`
  mutation TestSystemMail {
    testSystemMail
  }
`;
