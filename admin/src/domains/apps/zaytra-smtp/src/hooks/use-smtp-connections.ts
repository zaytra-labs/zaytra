"use client";

import { useCallback, useEffect, useState } from "react";
import type { AdminSdk } from "zaytra/admin";
import { useIntl } from "react-intl";
import { SMTP_CONNECTIONS_QUERY } from "../graphql";
import type { SmtpConnection, SmtpProviderPreset } from "../graphql/operation-types";

export function useSmtpConnections(sdk: AdminSdk) {
  const loadErrorMessage = useIntl().formatMessage({
    id: "admin.app.zaytra-smtp.errors.loadConnections",
  });
  const [connections, setConnections] = useState<SmtpConnection[]>([]);
  const [presets, setPresets] = useState<SmtpProviderPreset[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<Error | null>(null);

  const refetch = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const data = await sdk.graphql.query(SMTP_CONNECTIONS_QUERY, {});
      setConnections(data.smtpAppQuery.smtpConfigurations.edges.map(({ node }) => node));
      setPresets(data.smtpAppQuery.smtpProviderPresets);
    } catch (cause) {
      setError(cause instanceof Error ? cause : new Error(loadErrorMessage));
    } finally {
      setLoading(false);
    }
  }, [loadErrorMessage, sdk]);

  useEffect(() => {
    void refetch();
  }, [refetch]);

  return { connections, presets, loading, error, refetch };
}
