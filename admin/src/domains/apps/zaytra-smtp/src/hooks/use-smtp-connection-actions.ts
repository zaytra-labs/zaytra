"use client";

import { useCallback, useState } from "react";
import type { AdminSdk } from "zaytra/admin";
import { useIntl } from "react-intl";
import type {
  ApiGenericUserError,
  ApiSmtpConfigurationCreateInput,
  ApiSmtpConfigurationUpdateInput,
} from "@/graphql/types";
import { SmtpConfigurationLifecycleAction } from "@/graphql/types";
import {
  SMTP_CONNECTION_ACTIVATE_MUTATION,
  SMTP_CONNECTION_CREATE_MUTATION,
  SMTP_CONNECTION_DISCONNECT_MUTATION,
  SMTP_CONNECTION_UPDATE_MUTATION,
} from "../graphql";

function assertSuccess(userErrors: ApiGenericUserError[]) {
  if (userErrors.length > 0) {
    throw new Error(userErrors.map(({ message }) => message).join("\n"));
  }
}

export function useSmtpConnectionActions(sdk: AdminSdk) {
  const intl = useIntl();
  const [loading, setLoading] = useState(false);

  const run = useCallback(async <T>(operation: () => Promise<T>) => {
    setLoading(true);
    try {
      return await operation();
    } finally {
      setLoading(false);
    }
  }, []);

  const createConnection = useCallback(
    (input: ApiSmtpConfigurationCreateInput) =>
      run(async () => {
        const data = await sdk.graphql.mutate(SMTP_CONNECTION_CREATE_MUTATION, { input });
        const payload = data.smtpAppMutation.smtpConfigurationCreate;
        assertSuccess(payload.userErrors);
        return payload.smtpConfiguration;
      }),
    [run, sdk],
  );

  const updateConnection = useCallback(
    (smtpConfigurationId: string, operations: ApiSmtpConfigurationUpdateInput) =>
      run(async () => {
        const data = await sdk.graphql.mutate(SMTP_CONNECTION_UPDATE_MUTATION, {
          smtpConfigurationId,
          operations,
        });
        const payload = data.smtpAppMutation.smtpConfigurationUpdate;
        assertSuccess(payload.userErrors);
        return payload.smtpConfiguration;
      }),
    [run, sdk],
  );

  const activateConnection = useCallback(
    (connectionId: string) =>
      run(async () => {
        const data = await sdk.graphql.mutate(SMTP_CONNECTION_ACTIVATE_MUTATION, {
          smtpConfigurationId: connectionId,
          operations: {
            lifecycle: { action: SmtpConfigurationLifecycleAction.Activate },
          },
        });
        const payload = data.smtpAppMutation.smtpConfigurationUpdate;
        if (!payload) {
          throw new Error(intl.formatMessage({ id: "admin.app.zaytra-smtp.errors.notActivated" }));
        }
        assertSuccess(payload.userErrors);
        return payload.smtpConfiguration;
      }),
    [intl, run, sdk],
  );

  const disconnectConnection = useCallback(
    (connectionId: string) =>
      run(async () => {
        const data = await sdk.graphql.mutate(SMTP_CONNECTION_DISCONNECT_MUTATION, {
          smtpConfigurationId: connectionId,
        });
        const payload = data.smtpAppMutation.smtpConfigurationDelete;
        if (!payload) {
          throw new Error(
            intl.formatMessage({ id: "admin.app.zaytra-smtp.errors.notDisconnected" }),
          );
        }
        assertSuccess(payload.userErrors);
        return null;
      }),
    [intl, run, sdk],
  );

  return {
    loading,
    createConnection,
    updateConnection,
    activateConnection,
    disconnectConnection,
  };
}
