"use client";

import { useMutation, useApolloClient } from "@apollo/client/react";
import { useCallback } from "react";
import { UPDATE_PROFILE_MUTATION, CURRENT_USER_QUERY } from "../graphql";
import type {
  ApiUserUpdateProfileInput,
  ApiUserUpdatePayload,
  ApiUser,
  ApiGenericUserError,
} from "@/graphql/types";

interface UpdateProfileResult {
  user: ApiUser | null;
  userErrors: ApiGenericUserError[];
}

interface UseUpdateProfileReturn {
  updateProfile: (input: ApiUserUpdateProfileInput) => Promise<UpdateProfileResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for updating the current user's profile.
 * Can update firstName, lastName, and locale.
 * Automatically refetches current user after update.
 */
export function useUpdateProfile(): UseUpdateProfileReturn {
  const client = useApolloClient();
  const [mutate, { loading, error }] = useMutation<
    { userMutation: { userUpdate: ApiUserUpdatePayload } },
    { input: ApiUserUpdateProfileInput }
  >(UPDATE_PROFILE_MUTATION);

  const updateProfile = useCallback(
    async (input: ApiUserUpdateProfileInput): Promise<UpdateProfileResult> => {
      const result = await mutate({ variables: { input } });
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
    updateProfile,
    loading,
    error: error ?? null,
  };
}
