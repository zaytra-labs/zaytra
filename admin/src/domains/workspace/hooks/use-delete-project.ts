"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { DELETE_PROJECT_MUTATION } from "../graphql";
import type { ApiGenericUserError } from "@/graphql/types";

interface DeleteProjectResult {
  /**
   * ID of the deleted project, or null if deletion failed.
   */
  deletedProjectId: string | null;
  /**
   * List of validation/business logic errors.
   */
  userErrors: ApiGenericUserError[];
}

interface UseDeleteProjectReturn {
  /**
   * Function to delete a project.
   */
  deleteProject: (projectId: string) => Promise<DeleteProjectResult>;
  /**
   * Whether the mutation is in progress.
   */
  loading: boolean;
  /**
   * GraphQL/network error, if any.
   */
  error: Error | null;
}

/**
 * Hook for deleting a project.
 * Automatically refetches the projects list on success.
 *
 * @example
 * ```tsx
 * const { deleteProject, loading } = useDeleteProject();
 *
 * const handleDelete = async () => {
 *   const { deletedProjectId, userErrors } = await deleteProject({
 *     id: "project-123",
 *     organizationId: "org-456",
 *   });
 *
 *   if (userErrors.length > 0) {
 *     // Handle errors (e.g., permission denied)
 *   } else if (deletedProjectId) {
 *     // Project deleted successfully
 *   }
 * };
 * ```
 */
export function useDeleteProject(): UseDeleteProjectReturn {
  const [mutate, { loading, error }] = useMutation<
    {
      projectMutation: {
        projectDelete: {
          deletedProjectId: string | null;
          userErrors: ApiGenericUserError[];
        };
      };
    },
    { projectId: string }
  >(DELETE_PROJECT_MUTATION, {
    update: (cache, result) => {
      const deletedId = result.data?.projectMutation.projectDelete.deletedProjectId;
      if (!deletedId) {
        return;
      }

      // Remove the deleted project from the cache
      cache.evict({ id: cache.identify({ __typename: "Project", id: deletedId }) });
      cache.gc();
    },
  });

  const deleteProject = useCallback(
    async (projectId: string): Promise<DeleteProjectResult> => {
      const result = await mutate({ variables: { projectId } });
      const payload = result.data?.projectMutation.projectDelete;

      return {
        deletedProjectId: payload?.deletedProjectId ?? null,
        userErrors: payload?.userErrors ?? [],
      };
    },
    [mutate],
  );

  return {
    deleteProject,
    loading,
    error: error ?? null,
  };
}
