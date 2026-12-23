"use client";

import { useState, useCallback, useEffect, useRef } from "react";
import { asAuthError, pageSession } from "@/domains/auth/client";
import type { AccountSessions, AuthError } from "@/domains/auth/protocol";

export function useSessions() {
  const [account, setAccount] = useState<AccountSessions>();
  const [error, setError] = useState<AuthError>();
  const [loading, setLoading] = useState(true);
  const latest = useRef(0);

  const refetch = useCallback(async () => {
    const id = ++latest.current;
    setLoading(true);
    setError(undefined);
    try {
      const current = await pageSession.account("sessions", {});
      if (latest.current === id) {
        setAccount(current);
      }
    } catch (issue) {
      if (latest.current === id) {
        setError(asAuthError(issue));
      }
    } finally {
      if (latest.current === id) {
        setLoading(false);
      }
    }
  }, []);
  useEffect(() => {
    void refetch();
    return () => {
      latest.current++;
    };
  }, [refetch]);
  return { account, sessions: account?.sessions ?? [], loading, error, refetch };
}
