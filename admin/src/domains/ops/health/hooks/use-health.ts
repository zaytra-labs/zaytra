"use client";

import { useQuery } from "@apollo/client/react";
import {
  DEPENDENCY_HEALTH_QUERY,
  EXECUTORS_QUERY,
  TOPOLOGY_QUERY,
  type DependencyHealthQueryData,
  type ExecutorsQueryData,
  type TopologyQueryData,
} from "../graphql";

/** Dependencies, runtimes and executors as the platform observes them now. */
export function useHealth() {
  const dependencies = useQuery<DependencyHealthQueryData>(DEPENDENCY_HEALTH_QUERY, {
    notifyOnNetworkStatusChange: true,
  });
  const topology = useQuery<TopologyQueryData>(TOPOLOGY_QUERY);
  const executors = useQuery<ExecutorsQueryData>(EXECUTORS_QUERY);
  return {
    dependencies: dependencies.data?.dependencyHealth ?? [],
    runtimes: topology.data?.topology ?? [],
    executors: executors.data?.executors ?? [],
    loading: {
      dependencies: dependencies.loading && !dependencies.data,
      runtimes: topology.loading && !topology.data,
      executors: executors.loading && !executors.data,
    },
    refreshing: dependencies.loading,
    error: dependencies.error ?? topology.error ?? executors.error ?? null,
    refetch: () => Promise.all([dependencies.refetch(), topology.refetch(), executors.refetch()]),
  };
}
