"use client";

import { useCallback, useEffect, useMemo, useSyncExternalStore, type ReactNode } from "react";
import { useApolloClient, useQuery } from "@apollo/client/react";
import type { AuthStatus } from "@zaytra/auth";
import { AuthContext } from "../context";
import { CURRENT_USER_QUERY } from "../graphql";
import { pageSession, asAuthError } from "../client";
import { AuthError } from "../protocol";
import type { ApiUser } from "@/graphql/types";

/**
 * The Admin view of the platform login: the GraphQL `currentUser` of the login the page session
 * holds. `AdminAuthProvider` restores the session; a login change clears the Apollo cache first.
 */
export function SessionProvider({ children }: { children: ReactNode }) {
  const client = useApolloClient();
  const view = useSyncExternalStore(
    pageSession.subscribe,
    pageSession.getSnapshot,
    pageSession.getServerSnapshot,
  );
  useEffect(() => pageSession.onLoginChange(() => client.clearStore()), [client]);

  return (
    <CurrentUser key={view.generation} status={view.status}>
      {children}
    </CurrentUser>
  );
}

function sessionError(active: boolean, user: ApiUser | null, loading: boolean, error: unknown) {
  if (!active) {
    return null;
  }
  if (error) {
    return asAuthError(error);
  }
  return !user && !loading ? new AuthError("TOKEN_INVALID", 401) : null;
}

/** A different login always gets a new observable query, even for the same subject. */
function CurrentUser({ status, children }: { status: AuthStatus; children: ReactNode }) {
  const active = status === "signed-in";
  const { data, loading, error, refetch } = useQuery<{
    currentUser: ApiUser | null;
  }>(CURRENT_USER_QUERY, {
    skip: !active,
    context: { withoutSelection: true },
    fetchPolicy: "network-only",
    nextFetchPolicy: "cache-first",
  });
  const user = active ? (data?.currentUser ?? null) : null;
  // The library reloads its user after account changes made by its own components (a confirmed
  // email change, for example); the GraphQL user follows it.
  const email = useSyncExternalStore(
    pageSession.subscribe,
    () => pageSession.getSnapshot().user?.email ?? null,
    () => null,
  );
  useEffect(() => {
    if (active && user && email !== null && email !== user.email) {
      void refetch().catch(() => undefined);
    }
  }, [active, email, user, refetch]);
  const refresh = useCallback(async () => {
    if (active) {
      await refetch();
    } else {
      await pageSession.restore({ force: true });
    }
  }, [active, refetch]);
  const value = useMemo(
    () => ({
      user,
      isAuthenticated: !!user,
      isLoading: status === "loading" || (active && loading && !user),
      error: sessionError(active, user, loading, error),
      refetch: refresh,
    }),
    [active, status, user, loading, error, refresh],
  );
  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}
