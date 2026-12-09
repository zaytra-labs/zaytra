"use client";

import { useMutation, useApolloClient } from "@apollo/client/react";
import { useCallback } from "react";
import {
  REVOKE_SESSION_MUTATION,
  REVOKE_ALL_SESSIONS_MUTATION,
  MY_SESSIONS_QUERY,
} from "../graphql";
import type { ApiGenericUserError, ApiUserUpdatePayload } from "@/graphql/types";

interface RevokeSessionResult {
  success: boolean;
  userErrors: ApiGenericUserError[];
}

interface RevokeAllSessionsResult {
  revokedCount: number;
  userErrors: ApiGenericUserError[];
}

interface UseRevokeSessionReturn {
  revokeSession: (sessionId: string) => Promise<RevokeSessionResult>;
  revokeAllSessions: () => Promise<RevokeAllSessionsResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for revoking user sessions.
 * Provides methods to revoke a specific session or all sessions except current.
 */
export function useRevokeSession(): UseRevokeSessionReturn {
  const client = useApolloClient();
  const [revokeMutate, { loading: revokeLoading, error: revokeError }] = useMutation<
    { userMutation: { userUpdate: ApiUserUpdatePayload } },
    { sessionId: string }
  >(REVOKE_SESSION_MUTATION);

  const [revokeAllMutate, { loading: revokeAllLoading, error: revokeAllError }] = useMutation<{
    userMutation: { userUpdate: ApiUserUpdatePayload };
  }>(REVOKE_ALL_SESSIONS_MUTATION);

  const revokeSession = useCallback(
    async (sessionId: string): Promise<RevokeSessionResult> => {
      const result = await revokeMutate({ variables: { sessionId } });
      const payload = result.data?.userMutation.userUpdate;
      if (
        payload &&
        !payload.userErrors.length &&
        !payload.operationResults?.some((operation) => operation.errors.length)
      ) {
        await client.refetchQueries({ include: [MY_SESSIONS_QUERY] }).catch(() => undefined);
      }
      const operation = payload?.operationResults[0];

      return {
        success: operation?.applied ?? false,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    [revokeMutate, client],
  );

  const revokeAllSessions = useCallback(async (): Promise<RevokeAllSessionsResult> => {
    const result = await revokeAllMutate();
    const payload = result.data?.userMutation.userUpdate;
    if (
      payload &&
      !payload.userErrors.length &&
      !payload.operationResults?.some((operation) => operation.errors.length)
    ) {
      await client.refetchQueries({ include: [MY_SESSIONS_QUERY] }).catch(() => undefined);
    }
    const operation = payload?.operationResults[0];

    return {
      revokedCount: operation?.revokedSessionCount ?? 0,
      userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
    };
  }, [revokeAllMutate, client]);

  return {
    revokeSession,
    revokeAllSessions,
    loading: revokeLoading || revokeAllLoading,
    error: revokeError ?? revokeAllError ?? null,
  };
}
