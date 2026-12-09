"use client";

import { useMutation, useApolloClient } from "@apollo/client/react";
import { useCallback } from "react";
import { UPDATE_EMAIL_MUTATION } from "../graphql";
import { CURRENT_USER_QUERY } from "@/domains/auth/graphql";
import type {
  ApiUserUpdateEmailInput,
  ApiUserUpdatePayload,
  ApiUser,
  ApiGenericUserError,
} from "@/graphql/types";

interface UpdateEmailResult {
  user: ApiUser | null;
  userErrors: ApiGenericUserError[];
}

interface UseUpdateEmailReturn {
  updateEmail: (newEmail: string, currentPassword: string) => Promise<UpdateEmailResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for updating the current user's email address.
 * Automatically refetches current user after update.
 */
export function useUpdateEmail(): UseUpdateEmailReturn {
  const client = useApolloClient();
  const [mutate, { loading, error }] = useMutation<
    { userMutation: { userUpdate: ApiUserUpdatePayload } },
    { input: ApiUserUpdateEmailInput }
  >(UPDATE_EMAIL_MUTATION);

  const updateEmail = useCallback(
    async (newEmail: string, currentPassword: string): Promise<UpdateEmailResult> => {
      const result = await mutate({
        variables: { input: { newEmail: newEmail as any, currentPassword } },
      });
      const payload = result.data?.userMutation.userUpdate;
      if (
        payload &&
        !payload.userErrors.length &&
        !payload.operationResults?.some((operation) => operation.errors.length)
      ) {
        await client.refetchQueries({ include: [CURRENT_USER_QUERY] }).catch(() => undefined);
      }

      return {
        user: payload?.user ?? null,
        userErrors: payload?.userErrors ?? [],
      };
    },
    [mutate, client],
  );

  return {
    updateEmail,
    loading,
    error: error ?? null,
  };
}
