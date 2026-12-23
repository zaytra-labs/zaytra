"use client";

import { useMutation } from "@apollo/client/react";
import { organizationOutcome, refreshRoleViews } from "./organization-outcome";
import { useCallback } from "react";
import { DELETE_ROLE_MUTATION } from "../graphql";
import type { ApiOrganizationUpdatePayload, ApiGenericUserError } from "@/graphql/types";

interface DeleteRoleResult {
  deletedRoleId: string | null;
  userErrors: ApiGenericUserError[];
}

interface UseDeleteRoleReturn {
  deleteRole: (id: string, organizationId: string) => Promise<DeleteRoleResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for deleting a custom role.
 * System roles cannot be deleted.
 * The command revokes existing assignments atomically.
 */
export function useDeleteRole(): UseDeleteRoleReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationUpdate: ApiOrganizationUpdatePayload },
    { organizationId: string; roleId: string }
  >(DELETE_ROLE_MUTATION);

  const deleteRole = useCallback(
    async (id: string, organizationId: string): Promise<DeleteRoleResult> => {
      const result = await mutate({
        ...refreshRoleViews,
        variables: { organizationId, roleId: id },
      });
      const payload = result.data?.organizationUpdate;
      const { success, userErrors } = organizationOutcome(payload);
      const position = payload?.operationResults.find((op) => op.position === 0);
      return {
        deletedRoleId: success && position?.applied ? (position.entityId ?? null) : null,
        userErrors,
      };
    },
    [mutate],
  );

  return {
    deleteRole,
    loading,
    error: error ?? null,
  };
}
