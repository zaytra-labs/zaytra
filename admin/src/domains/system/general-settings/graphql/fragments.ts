import { gql } from "@apollo/client";

export const GENERAL_SETTINGS_PROJECT_FRAGMENT = gql`
  fragment GeneralSettingsProjectFields on Project {
    id
    name
    displayName
    status
  }
`;
