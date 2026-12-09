"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { UPDATE_ORGANIZATION_MUTATION } from "../graphql";
import type {
  ApiOrganizationUpdateInput,
  ApiOrganizationUpdatePayload,
  ApiOrganization,
  ApiGenericUserError,
} from "@/graphql/types";

interface UpdateOrganizationResult {
  organization: ApiOrganization | null;
  userErrors: ApiGenericUserError[];
}

interface UseUpdateOrganizationReturn {
  updateOrganization: (
    organizationId: string,
    operations: ApiOrganizationUpdateInput,
  ) => Promise<UpdateOrganizationResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for updating an existing organization.
 * Can update name and displayName.
 * Requires admin or owner permission.
 */
export function useUpdateOrganization(): UseUpdateOrganizationReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationMutation: { organizationUpdate: ApiOrganizationUpdatePayload } },
    { organizationId: string; operations: ApiOrganizationUpdateInput }
  >(UPDATE_ORGANIZATION_MUTATION);

  const updateOrganization = useCallback(
    async (
      organizationId: string,
      operations: ApiOrganizationUpdateInput,
    ): Promise<UpdateOrganizationResult> => {
      const result = await mutate({
        variables: { organizationId, operations },
      });
      const payload = result.data?.organizationMutation.organizationUpdate;

      return {
        organization: payload?.organization ?? null,
        userErrors: payload?.userErrors ?? [],
      };
    },
    [mutate],
  );

  return {
    updateOrganization,
    loading,
    error: error ?? null,
  };
}
