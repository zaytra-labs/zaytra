"use client";

import { organizationOutcome, refreshRoster } from "./organization-outcome";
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
  success: boolean;
  changed: boolean;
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
    { organizationUpdate: ApiOrganizationUpdatePayload },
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
        ...refreshRoster(organizationId),
        variables: { organizationId, input: { userId, domain, role } },
      });
      const payload = result.data?.organizationUpdate;
      return {
        ...organizationOutcome(payload),
        member: payload?.operationResults[0]?.member ?? null,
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
