"use client";

import { useMemo } from "react";
import { Button, Dropdown, Flex, List, Skeleton, Tag, Typography } from "antd";
import { createStyles } from "antd-style";
import { LuEllipsis } from "react-icons/lu";
import type { AdminPageProps } from "zaytra/admin";
import { SmtpConfigurationStatus as SmtpConnectionStatus } from "@/graphql/types";
import { Section } from "zaytra/admin";
import { SmtpSettingsForm, type SmtpSettings } from "./components/smtp-settings-form";
import { useSmtpConnection, useSmtpConnectionActions, useSmtpConnections } from "./hooks";
import type { SmtpConnection } from "./graphql/operation-types";
import {
  CREATE_SMTP_CONNECTION_MODAL_ID,
  SMTP_DISCONNECT_MODAL_ID,
  type CreateSmtpConnectionModalPayload,
  type CreateSmtpConnectionModalResult,
  type SmtpDisconnectModalPayload,
  type SmtpDisconnectModalResult,
} from "./modals";
import { useIntl, FormattedMessage } from "react-intl";
import { DangerZone } from "zaytra/admin";
import { EmptyState, ErrorState } from "zaytra/admin";

const useStyles = createStyles(({ token }) => ({
  stack: {
    display: "flex",
    flexDirection: "column",
    gap: token.padding,
  },
  connectionRow: {
    alignItems: "center",
    cursor: "pointer",
    display: "flex",
    gap: token.paddingSM,
    minWidth: 0,
    width: "100%",
  },
  connectionRowDisabled: {
    cursor: "not-allowed",
    opacity: 0.5,
  },
  connectionCopy: {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    minWidth: 0,
  },
  connectionStatus: {
    alignItems: "center",
    display: "flex",
    justifyContent: "space-between",
  },
}));

const dateFormatter = new Intl.DateTimeFormat("en-GB", {
  day: "numeric",
  month: "short",
  year: "numeric",
});

const statusPresentation = {
  [SmtpConnectionStatus.Active]: {
    color: "success",
    description: (
      <FormattedMessage id="admin.app.zaytra-smtp.page.thisConnectionDeliversTheProjectSOutgoingEm" />
    ),
    label: <FormattedMessage id="admin.app.zaytra-smtp.page.active" />,
  },
  [SmtpConnectionStatus.Inactive]: {
    color: "warning",
    description: (
      <FormattedMessage id="admin.app.zaytra-smtp.page.thisConnectionIsConfiguredButIsNotCurrent" />
    ),
    label: <FormattedMessage id="admin.app.zaytra-smtp.page.inactive" />,
  },
  [SmtpConnectionStatus.Disconnected]: {
    color: "default",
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
  return (
    <Tag variant="outlined" color={presentation.color}>
      {presentation.label}
    </Tag>
  );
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

function ConnectionsPage({ sdk }: { sdk: AdminPageProps["sdk"] }) {
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
  const query = useSmtpConnections(sdk);
  const actions = useSmtpConnectionActions(sdk);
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

  const activateConnection = async (connection: SmtpConnection) => {
    try {
      await actions.activateConnection(connection.id);
      sdk.notifications.success(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.smtpConnectionActivated",
        }),
      );
      await query.refetch();
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.unableToActivateSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
    }
  };

  return (
    <sdk.ui.Page
      onCreate={query.presets.length > 0 && !actions.loading ? () => void addConnection() : null}
    >
      <div className={styles.stack}>
        <ErrorAlert error={query.error} />
        <Section
          loading={query.loading}
          title={adminIntl.formatMessage({
            id: "admin.app.zaytra-smtp.page.smtpConnections",
          })}
        >
          {connections.length > 0 ? (
            <List
              dataSource={connections}
              renderItem={(connection) => {
                const isDisconnected = connection.status === SmtpConnectionStatus.Disconnected;
                const isInactive = connection.status === SmtpConnectionStatus.Inactive;

                return (
                  <List.Item>
                    <div
                      aria-disabled={isDisconnected}
                      className={cx(
                        styles.connectionRow,
                        isDisconnected && styles.connectionRowDisabled,
                      )}
                      role="link"
                      tabIndex={isDisconnected ? -1 : 0}
                      onClick={isDisconnected ? undefined : () => openConnection(connection.id)}
                      onKeyDown={
                        isDisconnected
                          ? undefined
                          : (event) => {
                              if (event.key === "Enter" || event.key === " ") {
                                openConnection(connection.id);
                              }
                            }
                      }
                    >
                      <div className={styles.connectionCopy}>
                        <Typography.Text strong ellipsis>
                          {connection.displayName}
                        </Typography.Text>
                        <Typography.Text type="secondary" ellipsis>
                          <FormattedMessage id="admin.app.zaytra-smtp.page.created" />{" "}
                          {dateFormatter.format(new Date(connection.createdAt))}
                        </Typography.Text>
                      </div>
                      <ConnectionStatus status={connection.status} />
                      {isInactive ? (
                        <Dropdown
                          menu={{
                            items: [
                              {
                                key: "activate",
                                label: adminIntl.formatMessage({
                                  id: "admin.app.zaytra-smtp.page.makeActive",
                                }),
                                onClick: () => {
                                  void activateConnection(connection);
                                },
                              },
                            ],
                          }}
                          trigger={["click"]}
                        >
                          <Button
                            aria-label={adminIntl.formatMessage(
                              {
                                id: "admin.app.zaytra-smtp.page.actionsForValue0",
                              },
                              { value0: connection.displayName },
                            )}
                            icon={<LuEllipsis size={16} />}
                            type="text"
                            onClick={(event) => event.stopPropagation()}
                          />
                        </Dropdown>
                      ) : null}
                    </div>
                  </List.Item>
                );
              }}
            />
          ) : (
            <EmptyState
              title={
                <FormattedMessage id="admin.app.zaytra-smtp.page.noSmtpConnectionsConfigured" />
              }
            />
          )}
        </Section>
      </div>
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
  const { styles } = useStyles();
  const query = useSmtpConnection(sdk, connectionId);
  const actions = useSmtpConnectionActions(sdk);
  const connection = query.connection;

  const updateConnection = async (settings: SmtpSettings) => {
    if (!connection) {
      return false;
    }
    try {
      await actions.updateConnection(connection.id, { fields: settings });
      sdk.notifications.success(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.smtpConnectionUpdated",
        }),
      );
      await query.refetch();
      return true;
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.unableToUpdateSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
      return false;
    }
  };

  const activateConnection = async () => {
    if (!connection) {
      return;
    }
    try {
      await actions.activateConnection(connection.id);
      sdk.notifications.success(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.smtpConnectionActivated",
        }),
      );
      await query.refetch();
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.unableToActivateSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
    }
  };

  const disconnectConnection = async () => {
    if (!connection) {
      return;
    }

    try {
      const result = await sdk.modals.open<SmtpDisconnectModalPayload, SmtpDisconnectModalResult>(
        SMTP_DISCONNECT_MODAL_ID,
        {
          connectionId: connection.id,
          displayName: connection.displayName,
        },
      );
      if (result.status === "submitted") {
        sdk.notifications.success(
          adminIntl.formatMessage({
            id: "admin.app.zaytra-smtp.page.smtpConnectionDisconnected",
          }),
        );
        sdk.navigation.openPath("connections");
      }
    } catch (error) {
      sdk.notifications.error(
        adminIntl.formatMessage({
          id: "admin.app.zaytra-smtp.page.unableToOpenDisconnectSmtpConnection",
        }),
        error instanceof Error ? error.message : undefined,
      );
    }
  };

  return (
    <sdk.ui.Page
      onBack={() => sdk.navigation.openPath("connections")}
      title={
        connection?.displayName ?? <Skeleton.Input active size="small" style={{ width: 180 }} />
      }
    >
      {query.loading && !connection ? (
        <sdk.ui.LoadingContent />
      ) : (
        <>
          <div className={styles.stack}>
            <ErrorAlert error={query.error} />
            {connection ? (
              <>
                <Section
                  actions={
                    connection.status === SmtpConnectionStatus.Inactive ? (
                      <Dropdown
                        menu={{
                          items: [
                            {
                              key: "activate",
                              label: adminIntl.formatMessage({
                                id: "admin.app.zaytra-smtp.page.makeActive",
                              }),
                              onClick: () => {
                                void activateConnection();
                              },
                            },
                          ],
                        }}
                        trigger={["click"]}
                      >
                        <Button
                          aria-label={adminIntl.formatMessage(
                            {
                              id: "admin.app.zaytra-smtp.page.actionsForValue0",
                            },
                            { value0: connection.displayName },
                          )}
                          icon={<LuEllipsis size={16} />}
                          loading={actions.loading}
                          size="small"
                          type="text"
                        />
                      </Dropdown>
                    ) : null
                  }
                  title={adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.page.smtpConnection",
                  })}
                >
                  <div className={styles.connectionStatus}>
                    <Flex vertical>
                      <Typography.Text strong>
                        <FormattedMessage id="admin.app.zaytra-smtp.page.connectionStatus" />
                      </Typography.Text>
                      <Typography.Text type="secondary">
                        {statusPresentation[connection.status].description}
                      </Typography.Text>
                    </Flex>
                    <ConnectionStatus status={connection.status} />
                  </div>
                </Section>

                <SmtpSettingsForm
                  key={connection.updatedAt}
                  disabled={connection.status === SmtpConnectionStatus.Disconnected}
                  hasStoredPassword={connection.hasPassword}
                  initialValue={createSettings(connection)}
                  loading={actions.loading}
                  presets={query.presets}
                  submitLabel={adminIntl.formatMessage({
                    id: "admin.app.zaytra-smtp.page.saveChanges",
                  })}
                  onSubmit={updateConnection}
                />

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
                      disabled: connection.status === SmtpConnectionStatus.Disconnected,
                      confirmDisabled: true,
                      onAction: disconnectConnection,
                    },
                  ]}
                />
              </>
            ) : query.loading ? null : (
              <EmptyState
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
