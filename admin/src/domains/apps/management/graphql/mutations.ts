import { gql } from "@apollo/client";

export const APP_INSTALL_MUTATION = gql`
  mutation AppInstall($input: AppInstallationCreateInput!) {
    appsMutation {
      appInstallationCreate(input: $input) {
        appInstallation {
          id
          appCode
          status
          installedVersion
          healthStatus
        }
        operation {
          id
          type
          status
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
`;

export const APP_SUSPEND_MUTATION = gql`
  mutation AppSuspend($appInstallationId: ID!, $operations: AppInstallationUpdateInput!) {
    appsMutation {
      appInstallationUpdate(appInstallationId: $appInstallationId, operations: $operations) {
        appInstallation {
          id
          status
          installedVersion
          healthStatus
        }
        operation {
          id
          type
          status
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
`;

export const APP_RESUME_MUTATION = gql`
  mutation AppResume($appInstallationId: ID!, $operations: AppInstallationUpdateInput!) {
    appsMutation {
      appInstallationUpdate(appInstallationId: $appInstallationId, operations: $operations) {
        appInstallation {
          id
          status
          installedVersion
          healthStatus
        }
        operation {
          id
          type
          status
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
`;

export const APP_UNINSTALL_MUTATION = gql`
  mutation AppUninstall($appInstallationId: ID!) {
    appsMutation {
      appInstallationDelete(appInstallationId: $appInstallationId) {
        deletedAppInstallationId
        operation {
          id
          type
          status
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
`;

export const APP_CHECK_READINESS_MUTATION = gql`
  mutation AppCheckReadiness($appInstallationId: ID!, $capability: String) {
    appsMutation {
      appInstallationCheckReadiness(
        appInstallationId: $appInstallationId
        capability: $capability
      ) {
        readiness {
          capability
          status
          reasonCode
          mode
          configurationRevision
          checkedAt
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
`;
