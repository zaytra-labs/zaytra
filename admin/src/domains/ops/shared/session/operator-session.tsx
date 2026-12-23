"use client";

import {
  createContext,
  useContext,
  useEffect,
  useMemo,
  useSyncExternalStore,
  type ReactNode,
} from "react";
import { useApolloClient, useQuery } from "@apollo/client/react";
import { pageSession } from "@/domains/auth/client";
import type { OpsOperator } from "@/graphql/ops-types";
import { CURRENT_OPERATOR_QUERY, type CurrentOperatorQueryData } from "../graphql";

export interface OperatorSessionValue {
  operator: OpsOperator | null;
  loading: boolean;
  error: Error | null;
  refetch: () => Promise<unknown>;
  /** A hint for the UI only: every Ops operation checks the capability again. */
  can: (capability: string) => boolean;
}

const OperatorSessionContext = createContext<OperatorSessionValue | null>(null);

export function usePageSessionView() {
  return useSyncExternalStore(
    pageSession.subscribe,
    pageSession.getSnapshot,
    pageSession.getServerSnapshot,
  );
}

/**
 * The Ops counterpart of the tenant `SessionProvider`: one operator read per login.
 * `AdminAuthProvider` restores the session; a login change clears the Apollo cache first.
 */
export function OperatorSessionProvider({ children }: { children: ReactNode }) {
  const client = useApolloClient();
  const view = usePageSessionView();
  useEffect(() => pageSession.onLoginChange(() => client.clearStore()), [client]);
  return (
    <CurrentOperator key={view.generation} active={view.status === "signed-in"}>
      {children}
    </CurrentOperator>
  );
}

function CurrentOperator({ active, children }: { active: boolean; children: ReactNode }) {
  const { data, loading, error, refetch } = useQuery<CurrentOperatorQueryData>(
    CURRENT_OPERATOR_QUERY,
    { skip: !active, fetchPolicy: "network-only", nextFetchPolicy: "cache-first" },
  );
  const operator = active ? (data?.currentOperator ?? null) : null;
  const value = useMemo<OperatorSessionValue>(
    () => ({
      operator,
      loading: active && loading && !operator,
      error: active ? (error ?? null) : null,
      refetch: () => refetch(),
      can: (capability) => !!operator?.capabilities.includes(capability),
    }),
    [active, operator, loading, error, refetch],
  );
  return (
    <OperatorSessionContext.Provider value={value}>{children}</OperatorSessionContext.Provider>
  );
}

export function useOperatorSession(): OperatorSessionValue {
  const value = useContext(OperatorSessionContext);
  if (!value) {
    throw new Error("useOperatorSession() requires OperatorSessionProvider");
  }
  return value;
}
