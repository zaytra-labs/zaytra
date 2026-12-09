"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { CREATE_PROJECT_MUTATION } from "../graphql";
import type { ApiProjectCreateInput, ApiProject, ApiGenericUserError } from "@/graphql/types";

type CreatedProject = Pick<ApiProject, "id" | "name" | "displayName" | "status" | "createdAt">;

interface CreateProjectResult {
  /**
   * The created project, or null if creation failed.
   */
  project: CreatedProject | null;
  /**
   * List of validation/business logic errors.
   */
  userErrors: ApiGenericUserError[];
}

interface UseCreateProjectReturn {
  /**
   * Function to create a new project.
   */
  createProject: (input: ApiProjectCreateInput) => Promise<CreateProjectResult>;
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
 * Hook for creating a new project within an organization.
 * Automatically refetches the projects list on success.
 *
 * @example
 * ```tsx
 * const { createProject, loading } = useCreateProject();
 *
 * const handleCreate = async () => {
 *   const { project, userErrors } = await createProject({
 *     organizationId: "org-123",
 *     name: "my-project",
 *     displayName: "My Project",
 *     locales: ["en"],
 *   });
 *
 *   if (userErrors.length > 0) {
 *     // Handle validation errors
 *   } else if (project) {
 *     // Project created successfully
 *   }
 * };
 * ```
 */
export function useCreateProject(): UseCreateProjectReturn {
  const [mutate, { loading, error }] = useMutation<
    {
      projectMutation: {
        projectCreate: {
          project: CreatedProject | null;
          userErrors: ApiGenericUserError[];
        };
      };
    },
    { input: ApiProjectCreateInput }
  >(CREATE_PROJECT_MUTATION);

  const createProject = useCallback(
    async (input: ApiProjectCreateInput): Promise<CreateProjectResult> => {
      const result = await mutate({
        variables: { input },

        awaitRefetchQueries: true,
      });
      const payload = result.data?.projectMutation.projectCreate;

      return {
        project: payload?.project ?? null,
        userErrors: payload?.userErrors ?? [],
      };
    },
    [mutate],
  );

  return {
    createProject,
    loading,
    error: error ?? null,
  };
}
