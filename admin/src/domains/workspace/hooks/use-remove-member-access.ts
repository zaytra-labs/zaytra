"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { REMOVE_MEMBER_ACCESS_MUTATION } from "../graphql";
import type {
  ApiMemberAccessRemoveInput,
  ApiOrganizationUpdatePayload,
  ApiGenericUserError,
} from "@/graphql/types";

interface RemoveMemberAccessResult {
  success: boolean;
  userErrors: ApiGenericUserError[];
}

interface UseRemoveMemberAccessReturn {
  removeMemberAccess: (
    organizationId: string,
    userId: string,
    domain: string,
  ) => Promise<RemoveMemberAccessResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for removing a member's access from a specific domain.
 * Unlike removeMember, this only removes access from a specific domain (e.g., a project).
 * The member retains access to other domains within the organization.
 */
export function useRemoveMemberAccess(): UseRemoveMemberAccessReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationMutation: { organizationUpdate: ApiOrganizationUpdatePayload } },
    { organizationId: string; input: ApiMemberAccessRemoveInput }
  >(REMOVE_MEMBER_ACCESS_MUTATION);

  const removeMemberAccess = useCallback(
    async (
      organizationId: string,
      userId: string,
      domain: string,
    ): Promise<RemoveMemberAccessResult> => {
      const result = await mutate({
        variables: { organizationId, input: { userId, domain } },
      });
      const payload = result.data?.organizationMutation.organizationUpdate;
      const operation = payload?.operationResults[0];

      return {
        success: operation?.applied ?? false,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    [mutate],
  );

  return {
    removeMemberAccess,
    loading,
    error: error ?? null,
  };
}
