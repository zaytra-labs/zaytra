"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { UPDATE_PROJECT_MUTATION } from "../graphql";
import type {
  ApiProjectUpdateInput,
  ApiProjectUpdateOperationResult,
  ApiProject,
  ApiGenericUserError,
} from "@/graphql/types";

interface UpdateProjectResult {
  /**
   * The updated project, or null if update failed.
   */
  project: ApiProject | null;
  /**
   * List of validation/business logic errors.
   */
  userErrors: ApiGenericUserError[];
  /** Result of each requested project update operation. */
  operationResults: ApiProjectUpdateOperationResult[];
}

interface UseUpdateProjectReturn {
  /**
   * Function to update a project.
   */
  updateProject: (
    projectId: string,

    operations: ApiProjectUpdateInput,
  ) => Promise<UpdateProjectResult>;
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
 * Hook for updating project settings.
 * The cache is automatically updated with the new project data.
 *
 * @example
 * ```tsx
 * const { updateProject, loading } = useUpdateProject();
 *
 * const handleUpdate = async () => {
 *   const { project, userErrors } = await updateProject("project-123", 0, {
 *     contactDetails: {
 *       name: "Updated Project Name",
 *       slug: "my-project",
 *       phoneNumbers: [],
 *     },
 *   });
 *
 *   if (userErrors.length > 0) {
 *     // Handle validation errors
 *   }
 * };
 * ```
 */
export function useUpdateProject(): UseUpdateProjectReturn {
  const [mutate, { loading, error }] = useMutation<
    {
      projectMutation: {
        projectUpdate: {
          project: ApiProject | null;
          operationResults: ApiProjectUpdateOperationResult[];
          userErrors: ApiGenericUserError[];
        };
      };
    },
    {
      projectId: string;
      operations: ApiProjectUpdateInput;
    }
  >(UPDATE_PROJECT_MUTATION);

  const updateProject = useCallback(
    async (
      projectId: string,

      operations: ApiProjectUpdateInput,
    ): Promise<UpdateProjectResult> => {
      const result = await mutate({
        variables: {
          projectId,
          operations,
        },
      });
      const payload = result.data?.projectMutation.projectUpdate;

      return {
        project: payload?.project ?? null,
        operationResults: payload?.operationResults ?? [],
        userErrors: payload?.userErrors ?? [],
      };
    },
    [mutate],
  );

  return {
    updateProject,
    loading,
    error: error ?? null,
  };
}
