"use client";

import { useCallback, useState } from "react";
import { asAuthError, pageSession } from "../client";

export function useSignOut() {
  const [loading, setLoading] = useState(false);
  const signOut = useCallback(
    async (options?: { allSessions?: boolean }) => {
      if (loading) {
        return;
      }
      setLoading(true);
      try {
        await pageSession.signOut({ everywhere: options?.allSessions });
      } catch (error) {
        pageSession.notify(asAuthError(error));
      } finally {
        setLoading(false);
      }
    },
    [loading],
  );
  return { signOut, loading };
}
