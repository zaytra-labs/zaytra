"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { DELETE_ROLE_MUTATION } from "../graphql";
import type { ApiRoleDeletePayload, ApiGenericUserError } from "@/graphql/types";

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
 * Roles with assigned users cannot be deleted.
 */
export function useDeleteRole(): UseDeleteRoleReturn {
  const [mutate, { loading, error }] = useMutation<
    { roleMutation: { roleDelete: ApiRoleDeletePayload } },
    { organizationId: string; roleId: string }
  >(DELETE_ROLE_MUTATION);

  const deleteRole = useCallback(
    async (id: string, organizationId: string): Promise<DeleteRoleResult> => {
      const result = await mutate({
        variables: { organizationId, roleId: id },
      });
      const payload = result.data?.roleMutation.roleDelete;

      return {
        deletedRoleId: payload?.deletedRoleId ?? null,
        userErrors: payload?.userErrors ?? [],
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
