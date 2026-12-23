"use client";

import { organizationOutcome, refreshRoster } from "./organization-outcome";
import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { GRANT_MEMBER_ACCESS_MUTATION } from "../graphql";
import type {
  ApiMemberAccessGrantInput,
  ApiOrganizationUpdatePayload,
  ApiMember,
  ApiGenericUserError,
} from "@/graphql/types";

interface GrantMemberAccessResult {
  member: ApiMember | null;
  success: boolean;
  changed: boolean;
  userErrors: ApiGenericUserError[];
}

interface UseGrantMemberAccessReturn {
  grantMemberAccess: (
    organizationId: string,
    userId: string,
    domain: string,
    role: string,
  ) => Promise<GrantMemberAccessResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for granting a first role in a specific domain.
 * Owner's role cannot be changed.
 * Domain can be "org" for organization-level or "project:{uuid}" for project-specific.
 */
export function useGrantMemberAccess(): UseGrantMemberAccessReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationUpdate: ApiOrganizationUpdatePayload },
    { organizationId: string; input: ApiMemberAccessGrantInput }
  >(GRANT_MEMBER_ACCESS_MUTATION);

  const grantMemberAccess = useCallback(
    async (
      organizationId: string,
      userId: string,
      domain: string,
      role: string,
    ): Promise<GrantMemberAccessResult> => {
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
    grantMemberAccess,
    loading,
    error: error ?? null,
  };
}
