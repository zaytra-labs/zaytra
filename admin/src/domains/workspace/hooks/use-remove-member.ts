"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { REMOVE_MEMBER_MUTATION } from "../graphql";
import type {
  ApiMemberRemoveInput,
  ApiOrganizationUpdatePayload,
  ApiGenericUserError,
} from "@/graphql/types";

interface RemoveMemberResult {
  removedMemberId: string | null;
  userErrors: ApiGenericUserError[];
}

interface UseRemoveMemberReturn {
  removeMember: (organizationId: string, userId: string) => Promise<RemoveMemberResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for removing a member from an organization.
 * Cannot remove the organization owner (transfer ownership first).
 * Automatically refetches organization data after removal.
 */
export function useRemoveMember(): UseRemoveMemberReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationMutation: { organizationUpdate: ApiOrganizationUpdatePayload } },
    { organizationId: string; input: ApiMemberRemoveInput }
  >(REMOVE_MEMBER_MUTATION);

  const removeMember = useCallback(
    async (organizationId: string, userId: string): Promise<RemoveMemberResult> => {
      const result = await mutate({
        variables: { organizationId, input: { userId } },
      });
      const payload = result.data?.organizationMutation.organizationUpdate;
      const operation = payload?.operationResults[0];

      return {
        removedMemberId: operation?.entityId ?? null,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    [mutate],
  );

  return {
    removeMember,
    loading,
    error: error ?? null,
  };
}
