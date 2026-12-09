"use client";

import { useQuery } from "@apollo/client/react";
import type { WatchQueryFetchPolicy } from "@apollo/client";
import { useCallback } from "react";
import { CURRENT_PROJECT_QUERY } from "../graphql";
import type { ApiProject } from "@/graphql/types";

interface UseCurrentProjectOptions {
  /**
   * Skip the query (useful for conditional fetching).
   */
  skip?: boolean;
  fetchPolicy?: WatchQueryFetchPolicy;
}

interface UseCurrentProjectReturn {
  /**
   * The current project from context, or null if not set.
   */
  project: ApiProject | null;
  /**
   * Whether the query is loading.
   */
  loading: boolean;
  /**
   * Error from the query, if any.
   */
  error: Error | null;
  /**
   * Refetch the current project.
   */
  refetch: () => Promise<void>;
}

/**
 * Hook for fetching the current project from context.
 * The current project is set via request headers (typically from cookies/localStorage).
 * Returns full project details including membership.
 *
 * @example
 * ```tsx
 * const { project, loading } = useCurrentProject();
 * if (project) {
 *   console.log(`Current project: ${project.displayName}`);
 * }
 * ```
 */
export function useCurrentProject(options: UseCurrentProjectOptions = {}): UseCurrentProjectReturn {
  const { skip = false, fetchPolicy = "cache-and-network" } = options;

  const { data, loading, error, refetch } = useQuery<{
    projectQuery: { currentProject: ApiProject | null };
  }>(CURRENT_PROJECT_QUERY, {
    skip,
    fetchPolicy,
  });
  const refetchCurrentProject = useCallback(async () => {
    await refetch();
  }, [refetch]);

  return {
    project: data?.projectQuery.currentProject ?? null,
    loading,
    error: error ?? null,
    refetch: refetchCurrentProject,
  };
}
