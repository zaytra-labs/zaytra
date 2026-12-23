/**
 * @e2eScope Navigation
 * @e2e UI-shrf — Load the changes made elsewhere and report a failure
 */
"use client";

import { useState } from "react";
import { useApolloClient } from "@apollo/client/react";
import { LuRefreshCw } from "react-icons/lu";
import { useIntl } from "react-intl";
import { Button, cn, useToast } from "zaytra/admin";

/** Reads the data of the open page again without a reload of the page. */
export function RefreshButton() {
  const intl = useIntl();
  const toast = useToast();
  const client = useApolloClient();
  const [loading, setLoading] = useState(false);

  const refresh = async () => {
    setLoading(true);
    try {
      await client.refetchQueries({ include: "active" });
    } catch (error) {
      console.error("[RefreshButton] refetch failed", error);
      toast.error("admin.core.shell.refreshFailed");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Button
      type="button"
      variant="ghost"
      size="icon-sm"
      disabled={loading}
      aria-busy={loading || undefined}
      aria-label={intl.formatMessage({ id: "admin.core.shell.refresh" })}
      data-testid="shell-refresh-button"
      onClick={() => void refresh()}
    >
      <LuRefreshCw className={cn(loading && "animate-spin")} />
    </Button>
  );
}
