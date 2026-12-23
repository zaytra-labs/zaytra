"use client";

import { organizationOutcome, refreshRoster } from "./organization-outcome";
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
  success: boolean;
  changed: boolean;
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
    { organizationUpdate: ApiOrganizationUpdatePayload },
    { organizationId: string; input: ApiMemberRemoveInput }
  >(REMOVE_MEMBER_MUTATION);

  const removeMember = useCallback(
    async (organizationId: string, userId: string): Promise<RemoveMemberResult> => {
      const result = await mutate({
        ...refreshRoster(organizationId),
        variables: { organizationId, input: { userId } },
      });
      const payload = result.data?.organizationUpdate;
      return {
        ...organizationOutcome(payload),
        removedMemberId: payload?.operationResults[0]?.entityId ?? null,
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
