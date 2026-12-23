"use client";

import { useState } from "react";
import { asAuthError, pageSession } from "@/domains/auth/client";

export function useRevokeSession(refetch: () => Promise<void>) {
  const [loading, setLoading] = useState(false);
  const revoke = async (sessionId?: string) => {
    if (loading) {
      return;
    }
    // A new attempt answers the notice of the previous one.
    pageSession.dismiss();
    setLoading(true);
    try {
      const result = sessionId
        ? await pageSession.account("sessions/revoke", { sessionId })
        : await pageSession.account("sessions/revoke-others", {});
      await refetch();
      return result.revoked;
    } catch (error) {
      const issue = asAuthError(error);
      pageSession.notify(issue);
      if (issue.code === "REVERIFIED") {
        // The confirmed sign-in is a new session of this list.
        await refetch();
      }
    } finally {
      setLoading(false);
    }
  };
  return { revoke, loading };
}
