/**
 * @e2eScope Mailer
 * @e2e UI-smst — Edit the settings of a connection and make a connection active
 * @e2e UI-smdt — Activate a connection, keep its credential and report a lost one
 */
"use client";

import { useMemo } from "react";
import { LuCircleCheck, LuEllipsis, LuTrash2 } from "react-icons/lu";
import type { AdminPageProps } from "zaytra/admin";
import { SmtpConfigurationStatus as SmtpConnectionStatus } from "@/graphql/types";
import {
  Badge,
  Text,
  Button,
  DangerZone,
  DataTable,
  EmptyState,
  Separator,
  ErrorState,
  Skeleton,
  ActionMenu,
} from "zaytra/admin";
import { SmtpSettingsForm } from "./components/smtp-settings-form";
import { useSmtpConnection, useSmtpConnectionActions, useSmtpConnections } from "./hooks";
import type { SmtpConnection } from "./graphql/operation-types";
import type { SmtpSettings } from "./smtp-settings";
import {
  CREATE_SMTP_CONNECTION_MODAL_ID,
  SMTP_DISCONNECT_MODAL_ID,
  type CreateSmtpConnectionModalPayload,
  type CreateSmtpConnectionModalResult,
  type SmtpDisconnectModalPayload,
  type SmtpDisconnectModalResult,
} from "./modals";
import { useIntl, FormattedMessage } from "react-intl";

const styles = {
  stack: "flex max-w-160 flex-col gap-6",
  form: "flex max-w-lg flex-col gap-4",
  connectionStatus: "flex items-center justify-between gap-4",
};

const statusPresentation = {
  [SmtpConnectionStatus.Active]: {
    variant: "success",
    description: (
      <FormattedMessage id="admin.app.zaytra-smtp.page.thisConnectionDeliversTheProjectSOutgoingEm" />
    ),
    label: <FormattedMessage id="admin.app.zaytra-smtp.page.active" />,
  },
  [SmtpConnectionStatus.Inactive]: {
    variant: "warning",
    description: (
      <FormattedMessage id="admin.app.zaytra-smtp.page.thisConnectionIsConfiguredButIsNotCurrent" />
    ),
    label: <FormattedMessage id="admin.app.zaytra-smtp.page.inactive" />,
  },
  [SmtpConnectionStatus.Disconnected]: {
    variant: "error",
    description: (
      <FormattedMessage id="admin.app.zaytra-smtp.page.thisConnectionIsPermanentlyDisabledAndIts" />
    ),
    label: <FormattedMessage id="admin.app.zaytra-smtp.page.disconnected" />,
  },
} as const;

function ErrorAlert({ error }: { error: Error | null }) {
  return error ? <ErrorState description={error.message} testId="smtp-load-error" /> : null;
}

function ConnectionStatus({ status }: { status: SmtpConnectionStatus }) {
  const presentation = statusPresentation[status];
  return <Badge variant={presentation.variant}>{presentation.label}</Badge>;
}

function createSettings(connection: SmtpConnection): SmtpSettings {
  return {
    displayName: connection.displayName,
    provider: connection.provider,
    host: connection.host,
    port: connection.port,
    security: connection.security,
    username: connection.username ?? undefined,
    password: "",
  };
}

/** Status changes offered both in the list and on the connection page. */
function useConnectionStatusActions(
  sdk: AdminPageProps["sdk"],
  onChanged: () => Promise<unknown> | void,
) {
  const intl = useIntl();
  const { activateConnection, loading } = useSmtpConnectionActions(sdk);
  const fail = (messageId: string, error: unknown) =>
    sdk.notifications.error(
      intl.formatMessage({ id: messageId }),
      error instanceof Error ? error.message : undefined,
    );

  const activate = async (connection: SmtpConnection) => {
    try {
      await activateConnection(connection.id);
      sdk.notifications.success(
        intl.formatMessage({ id: "admin.app.zaytra-smtp.page.smtpConnectionActivated" }),
      );
      await onChanged();
    } catch (error) {
      fail("admin.app.zaytra-smtp.page.unableToActivateSmtpConnection", error);
    }
  };

  const disconnect = async (connection: SmtpConnection) => {
    try {
      const result = await sdk.modals.open<SmtpDisconnectModalPayload, SmtpDisconnectModalResult>(
        SMTP_DISCONNECT_MODAL_ID,
        { connectionId: connection.id, displayName: connection.displayName },
      );
      if (result.status !== "submitted") {
        return;
      }
      sdk.notifications.success(
        intl.formatMessage({ id: "admin.app.zaytra-smtp.page.smtpConnectionDisconnected" }),
      );
      await onChanged();
    } catch (error) {
      fail("admin.app.zaytra-smtp.page.unableToOpenDisconnectSmtpConnection", error);
    }
  };

  return { activate, disconnect, loading };
}

function ConnectionsPage({ sdk }: { sdk: AdminPageProps["sdk"] }) {
  const adminIntl = useIntl();
  const query = useSmtpConnections(sdk);
  const actions = useConnectionStatusActions(sdk, query.refetch);
  const connections = useMemo(
    () =>
      [...query.connections].sort(
        (left, right) =>
          Number(left.status === SmtpConnectionStatus.Disconnected) -
          Number(right.status === SmtpConnectionStatus.Disconnected),
      ),
    [query.connections],
  );

  const openConnection = (connectionId: string) => {
    sdk.navigation.openPath(`connections/${connectionId}`);
  };

  const addConnection = async () => {
    try {
      const result = await sdk.modals.open<
        CreateSmtpConnectionModalPayload,
        CreateSmtpConnectionModalResult
      >(CREATE_SMTP_CONNECTION_MODAL_ID, { presets: query.presets });
      if (result.status !== "submitted") {
        return;
      }

      sdk.notifications.success(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.smtpConnectionAdded",
        }),
      );
      openConnection(result.data.connectionId);
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.unableToAddSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
    }
  };

  return (
    <sdk.ui.Page
      fullWidth
      onCreate={query.presets.length > 0 && !actions.loading ? () => void addConnection() : null}
    >
      <ErrorAlert error={query.error} />
      <DataTable
        rows={connections}
        rowKey={(connection) => connection.id}
        loading={query.loading}
        onRowClick={(connection) => {
          // A disconnected connection has nothing to open: its credentials are erased.
          if (connection.status !== SmtpConnectionStatus.Disconnected) {
            openConnection(connection.id);
          }
        }}
        empty={<FormattedMessage id="admin.app.zaytra-smtp.page.noSmtpConnectionsConfigured" />}
        columns={[
          {
            key: "connection",
            label: <FormattedMessage id="admin.app.zaytra-smtp.page.smtpConnection" />,
            className: "w-[44%]",
            render: (connection) => (
              <Text
                strong
                truncate
                tone={
                  connection.status === SmtpConnectionStatus.Disconnected ? "secondary" : undefined
                }
              >
                {connection.displayName}
              </Text>
            ),
          },
          {
            key: "created",
            label: <FormattedMessage id="admin.app.zaytra-smtp.page.created" />,
            render: (connection) =>
              adminIntl.formatDate(connection.createdAt, {
                day: "numeric",
                month: "short",
                year: "numeric",
              }),
          },
          {
            key: "status",
            label: <FormattedMessage id="admin.app.zaytra-smtp.page.connectionStatus" />,
            render: (connection) => <ConnectionStatus status={connection.status} />,
          },
          {
            key: "actions",
            label: <FormattedMessage id="admin.app.zaytra-smtp.page.actions" />,
            hideLabel: true,
            align: "end",
            className: "w-12",
            render: (connection) =>
              connection.status === SmtpConnectionStatus.Disconnected ? null : (
                <ActionMenu
                  align="end"
                  items={[
                    ...(connection.status === SmtpConnectionStatus.Inactive
                      ? [
                          {
                            key: "activate",
                            icon: <LuCircleCheck />,
                            label: adminIntl.formatMessage({
                              id: "admin.app.zaytra-smtp.page.makeActive",
                            }),
                            onClick: () => void actions.activate(connection),
                          },
                        ]
                      : []),
                    {
                      key: "disconnect",
                      icon: <LuTrash2 />,
                      danger: true,
                      label: adminIntl.formatMessage({
                        id: "admin.app.zaytra-smtp.page.disconnect",
                      }),
                      onClick: () => void actions.disconnect(connection),
                    },
                  ]}
                >
                  <Button
                    variant="ghost"
                    size="icon-sm"
                    type="button"
                    aria-label={adminIntl.formatMessage(
                      {
                        id: "admin.app.zaytra-smtp.page.actionsForValue0",
                      },
                      { value0: connection.displayName },
                    )}
                  >
                    <LuEllipsis />
                  </Button>
                </ActionMenu>
              ),
          },
        ]}
      />
    </sdk.ui.Page>
  );
}

function ConnectionDetailPage({
  sdk,
  connectionId,
}: {
  sdk: AdminPageProps["sdk"];
  connectionId: string;
}) {
  const adminIntl = useIntl();
  const query = useSmtpConnection(sdk, connectionId);
  const settingsActions = useSmtpConnectionActions(sdk);
  const openList = () => sdk.navigation.openPath("connections");
  const statusActions = useConnectionStatusActions(sdk, query.refetch);
  const connection = query.connection;

  const updateConnection = async (settings: SmtpSettings) => {
    if (!connection) {
      return;
    }
    try {
      await settingsActions.updateConnection(connection.id, { fields: settings });
      sdk.notifications.success(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.smtpConnectionUpdated",
        }),
      );
      await query.refetch();
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.unableToUpdateSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
    }
  };

  return (
    <sdk.ui.Page
      onBack={openList}
      title={connection?.displayName ?? <Skeleton className="h-6 w-40" style={{ width: 180 }} />}
    >
      {query.loading && !connection ? (
        <sdk.ui.LoadingContent />
      ) : (
        <>
          <div className={styles.stack}>
            <ErrorAlert error={query.error} />
            {connection ? (
              <>
                <div className={styles.form}>
                  <div className={styles.connectionStatus}>
                    <div className="flex flex-col">
                      <Text tone="secondary" className="text-xs">
                        <FormattedMessage id="admin.app.zaytra-smtp.page.connectionStatus" />
                      </Text>
                      <Text>{statusPresentation[connection.status].description}</Text>
                    </div>
                    <div className="flex items-center gap-2">
                      <ConnectionStatus status={connection.status} />
                      {connection.status === SmtpConnectionStatus.Inactive ? (
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          loading={statusActions.loading}
                          onClick={() => void statusActions.activate(connection)}
                        >
                          <FormattedMessage id="admin.app.zaytra-smtp.page.makeActive" />
                        </Button>
                      ) : null}
                    </div>
                  </div>
                  <Separator />
                  <SmtpSettingsForm
                    key={connection.updatedAt}
                    disabled={connection.status === SmtpConnectionStatus.Disconnected}
                    hasStoredPassword={connection.hasPassword}
                    initialValue={createSettings(connection)}
                    loading={settingsActions.loading}
                    presets={query.presets}
                    onCancel={openList}
                    onSubmit={updateConnection}
                  />
                </div>

                <DangerZone
                  title={adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.page.dangerZone",
                  })}
                  rows={[
                    {
                      key: "disconnect",
                      title: adminIntl.formatMessage({
                        id: "admin.app.zaytra-smtp.page.disconnectSmtpConnection",
                      }),
                      description: adminIntl.formatMessage({
                        id: "admin.app.zaytra-smtp.page.permanentlyDisablesThisConnectionAndErases",
                      }),
                      actionLabel: adminIntl.formatMessage({
                        id: "admin.app.zaytra-smtp.page.disconnect",
                      }),
                      icon: <LuTrash2 />,
                      disabled: connection.status === SmtpConnectionStatus.Disconnected,
                      confirmDisabled: true,
                      onAction: () => statusActions.disconnect(connection),
                    },
                  ]}
                />
              </>
            ) : query.loading ? null : (
              <EmptyState
                heading
                title={<FormattedMessage id="admin.app.zaytra-smtp.page.smtpConnectionNotFound" />}
              />
            )}
          </div>
        </>
      )}
    </sdk.ui.Page>
  );
}

export default function SmtpAdminPage({ sdk, route }: AdminPageProps) {
  const routeSegments = route.path.split("/").filter(Boolean);
  const connectionId =
    routeSegments[0] === "connections" && routeSegments.length > 1
      ? routeSegments.slice(1).join("/")
      : null;

  if (connectionId) {
    return <ConnectionDetailPage key={connectionId} connectionId={connectionId} sdk={sdk} />;
  }

  return <ConnectionsPage sdk={sdk} />;
}
