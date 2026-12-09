"use client";

import { useQuery } from "@apollo/client/react";
import { PROJECTS_QUERY } from "../graphql";
import type { ApiProject } from "@/graphql/types";

interface UseProjectsOptions {
  /**
   * Organization ID to fetch projects from.
   */
  organizationId: string;
  /**
   * Skip the query (useful for conditional fetching).
   */
  skip?: boolean;
}

interface UseProjectsReturn {
  /**
   * List of projects in the organization.
   */
  projects: ApiProject[];
  /**
   * Whether the query is loading.
   */
  loading: boolean;
  /**
   * Error from the query, if any.
   */
  error: Error | null;
  /**
   * Refetch the projects list.
   */
  refetch: () => void;
}

/**
 * Hook for fetching all projects in an organization.
 * Returns projects the current user has access to.
 *
 * @example
 * ```tsx
 * const { projects, loading } = useProjects({ organizationId: "org-123" });
 * ```
 */
export function useProjects(options: UseProjectsOptions): UseProjectsReturn {
  const { organizationId, skip = false } = options;

  const { data, loading, error, refetch } = useQuery<{
    projectQuery: { projects: { edges: Array<{ node: ApiProject }> } };
  }>(PROJECTS_QUERY, {
    variables: { organizationId },
    skip: skip || !organizationId,
    fetchPolicy: "cache-and-network",
  });

  return {
    projects: data?.projectQuery.projects.edges.map(({ node }) => node) ?? [],
    loading,
    error: error ?? null,
    refetch: () => void refetch(),
  };
}
