"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { CHANGE_MEMBER_ROLE_MUTATION } from "../graphql";
import type {
  ApiMemberRoleChangeInput,
  ApiOrganizationUpdatePayload,
  ApiMember,
  ApiGenericUserError,
} from "@/graphql/types";

interface ChangeMemberRoleResult {
  member: ApiMember | null;
  userErrors: ApiGenericUserError[];
}

interface UseChangeMemberRoleReturn {
  changeMemberRole: (
    organizationId: string,
    userId: string,
    domain: string,
    role: string,
  ) => Promise<ChangeMemberRoleResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for changing a member's role in a specific domain.
 * Owner's role cannot be changed.
 * Domain can be "org" for organization-level or "project:{uuid}" for project-specific.
 */
export function useChangeMemberRole(): UseChangeMemberRoleReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationMutation: { organizationUpdate: ApiOrganizationUpdatePayload } },
    { organizationId: string; input: ApiMemberRoleChangeInput }
  >(CHANGE_MEMBER_ROLE_MUTATION);

  const changeMemberRole = useCallback(
    async (
      organizationId: string,
      userId: string,
      domain: string,
      role: string,
    ): Promise<ChangeMemberRoleResult> => {
      const result = await mutate({
        variables: { organizationId, input: { userId, domain, role } },
      });
      const payload = result.data?.organizationMutation.organizationUpdate;

      return {
        member: null,
        userErrors: [
          ...(payload?.userErrors ?? []),
          ...(payload?.operationResults.flatMap(({ errors }) => errors) ?? []),
        ],
      };
    },
    [mutate],
  );

  return {
    changeMemberRole,
    loading,
    error: error ?? null,
  };
}
