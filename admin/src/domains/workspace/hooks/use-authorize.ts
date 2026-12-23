"use client";

import { useSession } from "@/domains/auth";
import { useApolloClient, useLazyQuery } from "@apollo/client/react";
import { useCallback, useEffect, useRef, useState } from "react";
import { AUTHORIZE_QUERY } from "../graphql";
import type { ApiAuthorizeInput, ApiAuthorizePayload } from "@/graphql/types";

interface AuthorizeResult {
  allowed: boolean;
  deniedReason: string | null;
}

// ============================================
// Reactive authorization hook (for continuous checks)
// ============================================

interface UseAuthorizeOptions {
  skip?: boolean;
}

interface UseAuthorizeReturn {
  allowed: boolean;
  deniedReason: string | null;
  loading: boolean;
  error: Error | null;
  refetch: () => void;
}

/**
 * Hook for reactive authorization checks.
 * Automatically re-checks when dependencies change.
 * Use for UI elements that need to show/hide based on permissions.
 *
 * @param input - Authorization check parameters
 * @param options - Optional configuration
 */
export function useAuthorize(
  input: ApiAuthorizeInput,
  options: UseAuthorizeOptions = {},
): UseAuthorizeReturn {
  const { skip = false } = options;

  const { user } = useSession();
  const client = useApolloClient();
  const [revision, reload] = useState(0);
  const { organizationId, domain, resource, action } = input;
  const key = JSON.stringify([user?.id, organizationId, domain, resource, action, revision, skip]);
  const [result, setResult] = useState<{
    key: string;
    payload?: ApiAuthorizePayload;
    error?: Error;
  }>();
  const active = !skip && !!user;
  useEffect(() => {
    if (!active) {
      setResult(undefined);
      return;
    }
    let current = true;
    void client
      .query<{ authorizationCheck: ApiAuthorizePayload }>({
        query: AUTHORIZE_QUERY,
        variables: { input: { organizationId, domain, resource, action } },
        fetchPolicy: "no-cache",
        context: { queryDeduplication: false },
      })
      .then(({ data }) => {
        if (current) {
          setResult({ key, payload: data?.authorizationCheck });
        }
      })
      .catch((error: Error) => {
        if (current) {
          setResult({ key, error });
        }
      });
    return () => {
      current = false;
    };
  }, [active, client, key, organizationId, domain, resource, action]);
  const value = active && result?.key === key ? result : undefined;
  return {
    allowed: value?.payload?.allowed ?? false,
    deniedReason: value?.payload?.deniedReason ?? null,
    loading: active && !value,
    error: value?.error ?? null,
    refetch: () => reload((n) => n + 1),
  };
}

// ============================================
// Lazy authorization hook (for on-demand checks)
// ============================================

interface UseAuthorizeCheckReturn {
  checkAuthorization: (input: ApiAuthorizeInput) => Promise<AuthorizeResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for on-demand authorization checks.
 * Use before performing actions that require specific permissions.
 * More efficient than reactive check when you only need to verify once.
 */
export function useAuthorizeCheck(): UseAuthorizeCheckReturn {
  const { user } = useSession();
  const session = useRef(user?.id);
  useEffect(() => {
    session.current = user?.id;
    return () => {
      session.current = undefined;
    };
  }, [user?.id]);
  const [executeQuery, { loading, error }] = useLazyQuery<
    { authorizationCheck: ApiAuthorizePayload },
    { input: ApiAuthorizeInput }
  >(AUTHORIZE_QUERY, {
    fetchPolicy: "no-cache",
  });

  const checkAuthorization = useCallback(
    async (input: ApiAuthorizeInput): Promise<AuthorizeResult> => {
      const result = await executeQuery({
        variables: { input },
        context: { queryDeduplication: false },
      });
      if (result.error) {
        throw result.error;
      }
      const payload =
        user?.id && session.current === user.id ? result.data?.authorizationCheck : undefined;

      return {
        allowed: payload?.allowed ?? false,
        deniedReason: payload?.deniedReason ?? null,
      };
    },
    [executeQuery, user?.id],
  );

  return {
    checkAuthorization,
    loading,
    error: error ?? null,
  };
}
