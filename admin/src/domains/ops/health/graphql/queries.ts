import { gql } from "@apollo/client";

/** Each Ops operation selects one root field, so health is read by three queries. */
export const DEPENDENCY_HEALTH_QUERY = gql`
  query DependencyHealth {
    dependencyHealth {
      dependency
      state
      observedAt
      latencyMs
    }
  }
`;

export const TOPOLOGY_QUERY = gql`
  query Topology {
    topology {
      name
      application
      services
      roles
      workerGroups
    }
  }
`;

export const EXECUTORS_QUERY = gql`
  query Executors {
    executors {
      id
      runtime
      application
      version
      state
      lastHeartbeatAt
      stale
    }
  }
`;
