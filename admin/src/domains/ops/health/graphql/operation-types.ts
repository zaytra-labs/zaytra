import type {
  OpsDependencyObservation,
  OpsExecutorHeartbeat,
  OpsRuntimePlacement,
} from "@/graphql/ops-types";

export interface DependencyHealthQueryData {
  dependencyHealth: OpsDependencyObservation[];
}

export interface TopologyQueryData {
  topology: OpsRuntimePlacement[];
}

export interface ExecutorsQueryData {
  executors: OpsExecutorHeartbeat[];
}
