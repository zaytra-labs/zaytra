"use client";

import { useCallback, useEffect, useState } from "react";
import type { AdminSdk } from "zaytra/admin";
import { useIntl } from "react-intl";
import { SMTP_CONNECTION_QUERY } from "../graphql";
import type { SmtpConnection, SmtpProviderPreset } from "../graphql/operation-types";

export function useSmtpConnection(sdk: AdminSdk, connectionId: string) {
  const loadErrorMessage = useIntl().formatMessage({
    id: "admin.app.zaytra-smtp.errors.loadConnection",
  });
  const [connection, setConnection] = useState<SmtpConnection | null>(null);
  const [presets, setPresets] = useState<SmtpProviderPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await sdk.graphql.query(SMTP_CONNECTION_QUERY, {
        id: connectionId,
      });
      setConnection(data.smtpAppQuery.smtpConfiguration);
      setPresets(data.smtpAppQuery.smtpProviderPresets);
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(loadErrorMessage));
    } finally {
      setLoading(false);
    }
  }, [connectionId, loadErrorMessage, sdk]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { connection, presets, loading, error, refetch };
}
