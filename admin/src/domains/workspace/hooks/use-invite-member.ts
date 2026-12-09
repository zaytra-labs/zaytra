"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { INVITE_MEMBER_MUTATION } from "../graphql";
import type {
  ApiMemberInviteInput,
  ApiOrganizationUpdatePayload,
  ApiMember,
  ApiRoleAssignment,
  ApiGenericUserError,
} from "@/graphql/types";

interface InviteMemberResult {
  member: ApiMember | null;
  userErrors: ApiGenericUserError[];
}

interface UseInviteMemberReturn {
  inviteMember: (
    organizationId: string,
    email: string,
    roles: ApiRoleAssignment[],
  ) => Promise<InviteMemberResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for inviting a new member to an organization.
 * Sends an invitation email to the specified address.
 * Automatically refetches organization data after invitation.
 */
export function useInviteMember(): UseInviteMemberReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationMutation: { organizationUpdate: ApiOrganizationUpdatePayload } },
    { organizationId: string; input: ApiMemberInviteInput }
  >(INVITE_MEMBER_MUTATION);

  const inviteMember = useCallback(
    async (
      organizationId: string,
      email: string,
      roles: ApiRoleAssignment[],
    ): Promise<InviteMemberResult> => {
      const result = await mutate({
        variables: {
          organizationId,
          input: { email: email as any, roles },
        },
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
    inviteMember,
    loading,
    error: error ?? null,
  };
}
