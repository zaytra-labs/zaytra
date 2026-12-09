import { gql } from "@apollo/client";

export const APPS_MANAGEMENT_QUERY = gql`
  query AppsManagement($where: AppWhereInput) {
    appsQuery {
      apps(first: 100, where: $where) {
        edges {
          node {
            code
            displayName
            description
            icon {
              url
              alt
            }
            version
            runtimeStatus
            runtimeHealth {
              status
              message
            }
            installed
            permissions {
              scope
              granted
            }
            capabilities {
              key
              assignmentMode
              operations {
                name
                action
              }
            }
            graphql {
              admin
            }
            installation {
              id
              status
              installedVersion
              targetVersion
              healthStatus
              readiness {
                capability
                status
                reasonCode
                mode
                configurationRevision
                checkedAt
              }
              installedAt
              suspendedAt
              updatedAt
              lastError {
                code
                message
              }
              lifecycleOperations(first: 10) {
                totalCount
                edges {
                  node {
                    id
                    type
                    status
                    targetVersion
                    actorType
                    startedAt
                    completedAt
                    createdAt
                    error {
                      code
                      message
                    }
                  }
                }
              }
            }
          }
        }
      }
    }
  }
`;
