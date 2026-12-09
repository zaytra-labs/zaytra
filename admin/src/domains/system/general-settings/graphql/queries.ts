import { gql } from "@apollo/client";
import { GENERAL_SETTINGS_PROJECT_FRAGMENT } from "./fragments";

export const GENERAL_SETTINGS_QUERY = gql`
  query GeneralSettings {
    projectQuery {
      currentProject {
        ...GeneralSettingsProjectFields
      }
    }
  }
  ${GENERAL_SETTINGS_PROJECT_FRAGMENT}
`;
