"use client";

import { AppReadinessTag } from "../components/app-readiness";
import { AppStatusTag } from "../components/app-status-tag";
import { useCheckAppReadiness } from "../hooks/use-check-app-readiness";
import { useMemo, useState } from "react";
import {
  Avatar,
  Badge,
  Button,
  Collapse,
  Flex,
  Tag,
  Timeline,
  Tooltip,
  Typography,
  theme,
} from "antd";
import { createStyles } from "antd-style";
import {
  LuActivity,
  LuCircleCheck,
  LuChevronLeft,
  LuChevronRight,
  LuCodeXml,
  LuExternalLink,
  LuShieldCheck,
} from "react-icons/lu";
import {
  AppInstallationStatus,
  AppLifecycleOperationStatus,
  AppRuntimeStatus,
} from "@/graphql/types";
import { EntityDetailModalShell, useModalStackContext } from "@/layouts/modals";
import { AuditTimeline, EntityAuditMetadata } from "@/domains/audit";
import { usePathParams } from "@/registry";
import { Section } from "zaytra/admin";
import { useToast } from "zaytra/admin";
import { createExtensionPath } from "../../runtime/extension-route";
import type { ManagementAppListItem } from "../graphql/operation-types";
import { useAppLifecycleActions, useAppsManagement, useInstallApp } from "../hooks";
import type { AppManagementModalPayload } from "../modals";
import { FormattedMessage, useIntl } from "react-intl";
import type { IntlShape } from "react-intl";
import { useConfirm } from "zaytra/admin";
import { DangerZone } from "zaytra/admin";
import { EmptyState } from "zaytra/admin";
import { FormRow } from "zaytra/admin";

const PENDING_STATUSES = new Set<AppInstallationStatus>([
  AppInstallationStatus.Installing,
  AppInstallationStatus.PendingConsent,
  AppInstallationStatus.Resuming,
  AppInstallationStatus.Suspending,
  AppInstallationStatus.Uninstalling,
  AppInstallationStatus.Updating,
]);

const PERMISSIONS_PAGE_SIZE = 5;

const useStyles = createStyles(({ token }) => ({
  content: {
    display: "flex",
    flexDirection: "column",
    flexShrink: 0,
    gap: token.margin,
  },
  summary: {
    display: "flex",
    alignItems: "center",
    gap: token.margin,
  },
  avatar: {
    flex: "0 0 auto",
    borderRadius: token.borderRadiusLG,
  },
  summaryCopy: {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    minWidth: 0,
  },
  appName: {
    fontSize: token.fontSizeLG,
    lineHeight: token.lineHeightLG,
  },
  meta: {
    fontSize: token.fontSizeSM,
  },
  description: {
    margin: `${token.marginXS}px 0 0 !important`,
    color: token.colorTextSecondary,
  },
  rows: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginSM,
  },
  permissionHeader: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: token.marginXS,
  },
  permissionList: {
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadiusLG,
    overflow: "hidden",
  },
  permissionListPaged: {
    minHeight: PERMISSIONS_PAGE_SIZE * (token.controlHeightSM + token.paddingXS * 2),
  },
  permissionRow: {
    display: "flex",
    alignItems: "center",
    gap: token.marginXS,
    boxSizing: "border-box",
    height: token.controlHeightSM + token.paddingXS * 2,
    paddingInline: token.paddingSM,
    "& + &": {
      borderTop: `1px solid ${token.colorBorderSecondary}`,
    },
  },
  permissionIcon: {
    flex: "0 0 auto",
    width: 16,
    height: 16,
    color: token.colorPrimary,
  },
  permissionScope: {
    flex: 1,
    minWidth: 0,
    fontSize: token.fontSizeSM,
  },
  permissionTag: {
    marginInlineEnd: 0,
  },
  accessRow: {
    display: "flex",
    alignItems: "flex-start",
    gap: token.marginSM,
    padding: `${token.paddingSM}px ${token.padding}px`,
    borderRadius: token.borderRadiusLG,
    background: token.colorFillQuaternary,
  },
  accessIcon: {
    flex: "0 0 auto",
    width: 18,
    height: 18,
    marginTop: 1,
    color: token.colorPrimary,
  },
  accessCopy: {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    minWidth: 0,
  },
  accessName: {
    fontSize: token.fontSizeSM,
  },
  accessDescription: {
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  },
  surface: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: token.marginSM,
    padding: `${token.paddingSM}px ${token.padding}px`,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: token.borderRadiusLG,
  },
  surfaceName: {
    display: "flex",
    alignItems: "center",
    gap: token.marginXS,
  },
  timeline: {
    marginTop: token.marginXS,
    "& .ant-timeline-item-section": {
      minWidth: 0,
    },
    "& .ant-timeline-item-content": {
      width: "100%",
      minWidth: 0,
    },
  },
  timelineEntry: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto",
    alignItems: "start",
    gap: token.margin,
    width: "100%",
    minWidth: 0,
    "@media (max-width: 700px)": {
      gridTemplateColumns: "minmax(0, 1fr)",
    },
  },
  timelineCopy: {
    display: "flex",
    flexDirection: "column",
    alignItems: "flex-start",
    minWidth: 0,
  },
  timelineMeta: {
    alignItems: "flex-end",
    "@media (max-width: 700px)": {
      alignItems: "flex-start",
    },
  },
  timelineStatus: {
    marginInlineEnd: 0,
  },
  timelineDate: {
    fontSize: token.fontSizeSM,
    whiteSpace: "nowrap",
  },
  controlRow: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: token.marginLG,
  },
  controlCopy: {
    display: "flex",
    flexDirection: "column",
    minWidth: 0,
  },
}));

const formatLabel = (value: string) =>
  value
    .toLowerCase()
    .replaceAll("_", " ")
    .replaceAll(".", " · ")
    .replace(/\b\w/g, (character) => character.toUpperCase());

const formatDate = (intl: IntlShape, value?: string | null) =>
  value
    ? new Intl.DateTimeFormat(undefined, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : intl.formatMessage({ id: "admin.apps.management.appManagementModal.inProgress" });

const getOperationColor = (status: AppLifecycleOperationStatus) => {
  if (status === AppLifecycleOperationStatus.Succeeded) {
    return "green";
  }
  if (status === AppLifecycleOperationStatus.Failed) {
    return "red";
  }
  return "blue";
};

function AppSummary({
  app,
  openHref,
  onChecked,
}: {
  app: ManagementAppListItem;
  openHref: string | null;
  onChecked: () => Promise<void>;
}) {
  const check = useCheckAppReadiness();
  const { styles } = useStyles();
  const version = app.installation?.installedVersion ?? app.version;

  return (
    <Section>
      <div className={styles.summary}>
        <Avatar
          className={styles.avatar}
          shape="square"
          size={40}
          src={app.icon.url}
          alt={app.icon.alt}
        />
        <div className={styles.summaryCopy}>
          <Typography.Text className={styles.appName} strong>
            {app.displayName}
          </Typography.Text>
          <Flex align="center" wrap gap={8}>
            <Typography.Text className={styles.meta} type="secondary">
              <FormattedMessage id="admin.apps.management.appManagementModal.version" /> {version}
            </Typography.Text>
            <AppStatusTag app={app} />
          </Flex>
        </div>
        <Flex wrap gap={8}>
          {app.installation?.status === AppInstallationStatus.Active ? (
            <Button
              disabled={!check.allowed}
              loading={check.loading}
              size="small"
              onClick={async () => {
                if (!app.installation) {
                  return;
                }
                await check.check(app.installation.id);
                await onChecked();
              }}
            >
              <FormattedMessage id="admin.apps.management.readiness.check" />
            </Button>
          ) : null}
          {openHref ? (
            <Button href={openHref} icon={<LuExternalLink aria-hidden />} size="small">
              <FormattedMessage id="admin.apps.management.appManagementModal.open" />
            </Button>
          ) : null}
        </Flex>
      </div>
      <Typography.Paragraph className={styles.description}>{app.description}</Typography.Paragraph>
    </Section>
  );
}

function PermissionList({ app }: { app: ManagementAppListItem }) {
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
  const { token } = theme.useToken();
  const [page, setPage] = useState(0);
  const { permissions } = app;
  if (permissions.length === 0) {
    return null;
  }

  const pageCount = Math.ceil(permissions.length / PERMISSIONS_PAGE_SIZE);
  const currentPage = Math.min(page, pageCount - 1);
  const visiblePermissions = permissions.slice(
    currentPage * PERMISSIONS_PAGE_SIZE,
    (currentPage + 1) * PERMISSIONS_PAGE_SIZE,
  );

  return (
    <>
      <div className={styles.permissionHeader}>
        <Flex align="center" gap="small">
          <Typography.Text strong>
            {app.installed ? (
              <FormattedMessage id="admin.apps.management.appManagementModal.grantedPermissions" />
            ) : (
              <FormattedMessage id="admin.apps.management.appManagementModal.requestedPermissions" />
            )}
          </Typography.Text>
          <Badge count={permissions.length} showZero color={token.colorPrimary} />
        </Flex>
        {pageCount > 1 ? (
          <Flex gap={4}>
            <Button
              size="small"
              type="text"
              icon={<LuChevronLeft aria-hidden />}
              aria-label={adminIntl.formatMessage({
                id: "admin.apps.management.appManagementModal.previousPage",
              })}
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            />
            <Button
              size="small"
              type="text"
              icon={<LuChevronRight aria-hidden />}
              aria-label={adminIntl.formatMessage({
                id: "admin.apps.management.appManagementModal.nextPage",
              })}
              disabled={currentPage === pageCount - 1}
              onClick={() => setPage(currentPage + 1)}
            />
          </Flex>
        ) : null}
      </div>
      <div className={cx(styles.permissionList, pageCount > 1 && styles.permissionListPaged)}>
        {visiblePermissions.map(({ granted, scope }) => (
          <div className={styles.permissionRow} key={scope}>
            <LuShieldCheck aria-hidden className={styles.permissionIcon} />
            <Typography.Text className={styles.permissionScope} ellipsis={{ tooltip: scope }}>
              {scope}
            </Typography.Text>
            {app.installed && !granted ? (
              <Tooltip
                title={
                  <FormattedMessage id="admin.apps.management.appManagementModal.permissionRequestedButNotGranted" />
                }
              >
                <Tag variant="outlined" className={styles.permissionTag}>
                  <FormattedMessage id="admin.apps.management.appManagementModal.notGranted" />
                </Tag>
              </Tooltip>
            ) : null}
          </div>
        ))}
      </div>
    </>
  );
}

function AccessAndCapabilities({ app }: { app: ManagementAppListItem }) {
  const adminIntl = useIntl();
  const { styles } = useStyles();

  return (
    <Section
      title={adminIntl.formatMessage({
        id: "admin.apps.management.appManagementModal.accessAndCapabilities",
      })}
      description={adminIntl.formatMessage({
        id: "admin.apps.management.appManagementModal.permissionsAndPlatformSurfacesDeclaredByTh",
      })}
    >
      <div className={styles.rows}>
        <PermissionList app={app} />

        {app.installation?.status === AppInstallationStatus.Active ? (
          <Flex wrap gap={8}>
            {app.installation.readiness
              .filter((item) => item.capability !== null)
              .map((item) => (
                <AppReadinessTag key={item.capability} readiness={item} />
              ))}
          </Flex>
        ) : null}

        {app.permissions.length === 0 ? (
          <EmptyState
            title={
              <FormattedMessage id="admin.apps.management.appManagementModal.thisAppDoesNotRequestAdditionalPermissions" />
            }
            icon={<LuShieldCheck />}
          />
        ) : null}

        <FormRow>
          {[
            {
              label: adminIntl.formatMessage({
                id: "admin.apps.management.appManagementModal.adminApi",
              }),
              enabled: app.graphql.admin,
            },
          ].map(({ label, enabled }) => (
            <div className={styles.surface} key={label}>
              <span className={styles.surfaceName}>
                <LuCodeXml aria-hidden />
                <Typography.Text strong>{label}</Typography.Text>
              </span>
              <Tag variant="outlined" color={enabled ? "green" : "default"}>
                {enabled ? (
                  <FormattedMessage id="admin.apps.management.appManagementModal.enabled" />
                ) : (
                  <FormattedMessage id="admin.apps.management.appManagementModal.disabled" />
                )}
              </Tag>
            </div>
          ))}
        </FormRow>

        {app.capabilities.map((capability) => (
          <div className={styles.accessRow} key={capability.key}>
            <LuActivity aria-hidden className={styles.accessIcon} />
            <div className={styles.accessCopy}>
              <Typography.Text className={styles.accessName} strong>
                {formatLabel(capability.key)}
              </Typography.Text>
              <Typography.Text className={styles.accessDescription}>
                {capability.operations.map(({ name }) => formatLabel(name)).join(", ") ||
                  adminIntl.formatMessage({
                    id: "admin.apps.management.appManagementModal.noOperationsDeclared",
                  })}
              </Typography.Text>
            </div>
            <Tag variant="outlined">{formatLabel(capability.assignmentMode)}</Tag>
          </div>
        ))}
      </div>
    </Section>
  );
}

function AppHistory({ app }: { app: ManagementAppListItem }) {
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
  const installation = app.installation;
  if (!installation) {
    return null;
  }

  const operations = installation.lifecycleOperations.edges.map(({ node }) => node);

  return (
    <Section
      title={adminIntl.formatMessage({
        id: "admin.apps.management.appManagementModal.appHistory",
      })}
      description={adminIntl.formatMessage({
        id: "admin.apps.management.appManagementModal.installationAndLifecycleActivityForThisSto",
      })}
    >
      {operations.length > 0 ? (
        <Timeline
          className={styles.timeline}
          items={operations.map((operation) => ({
            color: getOperationColor(operation.status),
            icon:
              operation.status === AppLifecycleOperationStatus.Succeeded ? (
                <LuCircleCheck aria-hidden />
              ) : undefined,
            content: (
              <div className={styles.timelineEntry}>
                <div className={styles.timelineCopy}>
                  <Typography.Text strong>{formatLabel(operation.type)}</Typography.Text>
                  <Typography.Text type="secondary">
                    <FormattedMessage id="admin.apps.management.appManagementModal.version" />{" "}
                    {operation.targetVersion}
                  </Typography.Text>
                  {operation.error ? (
                    <Typography.Text type="danger">{operation.error.message}</Typography.Text>
                  ) : null}
                </div>
                <div className={cx(styles.timelineCopy, styles.timelineMeta)}>
                  <Tag
                    variant="outlined"
                    className={styles.timelineStatus}
                    color={getOperationColor(operation.status)}
                  >
                    {formatLabel(operation.status)}
                  </Tag>
                  <Typography.Text className={styles.timelineDate} type="secondary">
                    {formatDate(
                      adminIntl,
                      operation.completedAt ?? operation.startedAt ?? operation.createdAt,
                    )}
                  </Typography.Text>
                </div>
              </div>
            ),
          }))}
        />
      ) : (
        <EmptyState
          title={
            <FormattedMessage id="admin.apps.management.appManagementModal.noLifecycleActivityYet" />
          }
          variant="plain"
        />
      )}

      <Collapse
        ghost
        items={[
          {
            key: "technical-details",
            label: adminIntl.formatMessage({
              id: "admin.apps.management.appManagementModal.technicalDetails",
            }),
            children: (
              <Flex vertical gap={8}>
                <Typography.Text>
                  <FormattedMessage id="admin.apps.management.appManagementModal.installationId" />{" "}
                  <Typography.Text code>{installation.id}</Typography.Text>
                </Typography.Text>
                <Typography.Text>
                  <FormattedMessage id="admin.apps.management.appManagementModal.status" />{" "}
                  <Typography.Text code>{installation.status}</Typography.Text>
                </Typography.Text>
                <Typography.Text>
                  <FormattedMessage id="admin.apps.management.appManagementModal.health" />{" "}
                  <Typography.Text code>{installation.healthStatus}</Typography.Text>
                </Typography.Text>
                <Typography.Text>
                  <FormattedMessage id="admin.apps.management.appManagementModal.updated" />{" "}
                  {formatDate(adminIntl, installation.updatedAt)}
                </Typography.Text>
              </Flex>
            ),
          },
        ]}
      />
    </Section>
  );
}

export const AppManagementModal = () => {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const toast = useToast();
  const confirm = useConfirm();
  const { payload } = useModalStackContext();
  const { getParam } = usePathParams();
  const { appCode } = payload as AppManagementModalPayload;
  const { apps, loading, error, refetch } = useAppsManagement();
  const { installApp, loading: installing, error: installError } = useInstallApp();
  const { runAction, loading: lifecycleLoading, error: lifecycleError } = useAppLifecycleActions();
  const app = useMemo(() => apps.find(({ code }) => code === appCode) ?? null, [appCode, apps]);

  const install = async () => {
    if (!app) {
      return;
    }
    const result = await installApp({
      appCode: app.code,
      grantedScopes: app.permissions.map(({ scope }) => scope),
    });
    if (toast.userErrors(result.userErrors)) {
      return;
    }
    toast.success(
      adminIntl.formatMessage(
        { id: "admin.apps.management.appManagementModal.installStarted" },
        { name: app.displayName },
      ),
    );
  };

  const confirmInstall = async () => {
    if (!app) {
      return;
    }
    const permissions = app.permissions.length;
    const confirmed = await confirm({
      title: adminIntl.formatMessage(
        { id: "admin.apps.management.appManagementModal.installTitle" },
        { name: app.displayName },
      ),
      content:
        permissions > 0
          ? adminIntl.formatMessage(
              { id: "admin.apps.management.appManagementModal.installContentPermissions" },
              { count: permissions },
            )
          : adminIntl.formatMessage({
              id: "admin.apps.management.appManagementModal.installContentNoPermissions",
            }),
      okText: adminIntl.formatMessage({
        id: "admin.apps.management.appManagementModal.installApp",
      }),
    });
    if (confirmed) {
      await install();
    }
  };

  const runLifecycleAction = async (action: "resume" | "suspend" | "uninstall") => {
    if (!app?.installation) {
      return;
    }
    const result = await runAction(action, app.installation.id);
    if (toast.userErrors(result.userErrors)) {
      return;
    }
    const startedMessageId = {
      resume: "admin.apps.management.appManagementModal.resumeStarted",
      suspend: "admin.apps.management.appManagementModal.suspendStarted",
      uninstall: "admin.apps.management.appManagementModal.uninstallStarted",
    }[action];
    toast.success(adminIntl.formatMessage({ id: startedMessageId }, { name: app.displayName }));
  };

  const installed = Boolean(app?.installed && app.installation);
  const pending = app?.installation ? PENDING_STATUSES.has(app.installation.status) : false;
  const suspended = app?.installation?.status === AppInstallationStatus.Suspended;
  const orgName = getParam("orgName") ?? "";
  const projectName = getParam("projectName") ?? "";
  const openHref =
    app && app.installation?.status === AppInstallationStatus.Active
      ? createExtensionPath({
          orgName,
          projectName,
          descriptor: { owner: { kind: "app", code: app.code }, module: app.code },
        })
      : null;

  return (
    <EntityDetailModalShell
      entity={app}
      loading={loading}
      error={error}
      onRetry={refetch}
      title={
        app?.displayName ??
        adminIntl.formatMessage({ id: "admin.apps.management.appManagementModal.app" })
      }
      headerExtra={
        app?.installation ? (
          <EntityAuditMetadata
            entityId={app.installation.id}
            fallbackOccurredAt={app.installation.updatedAt}
          />
        ) : null
      }
      actionError={{ transport: (installError ?? lifecycleError)?.message }}
      audit={(loaded) =>
        loaded.installation ? (
          <AuditTimeline entityId={loaded.installation.id} entityName={loaded.displayName} />
        ) : null
      }
    >
      {(loaded) => (
        <div className={styles.content}>
          <AppSummary app={loaded} openHref={openHref} onChecked={refetch} />
          <AccessAndCapabilities app={loaded} />
          {installed ? <AppHistory app={loaded} /> : null}

          {installed ? (
            <>
              {suspended ? (
                <Section
                  title={adminIntl.formatMessage({
                    id: "admin.apps.management.appManagementModal.appControls",
                  })}
                >
                  <div className={styles.controlRow}>
                    <div className={styles.controlCopy}>
                      <Typography.Text strong>
                        <FormattedMessage id="admin.apps.management.appManagementModal.resumeApp" />
                      </Typography.Text>
                      <Typography.Text type="secondary">
                        <FormattedMessage id="admin.apps.management.appManagementModal.restoreThisAppAndItsProjectAccess" />
                      </Typography.Text>
                    </div>
                    <Button
                      disabled={pending}
                      loading={lifecycleLoading}
                      onClick={() => void runLifecycleAction("resume")}
                      size="small"
                    >
                      <FormattedMessage id="admin.apps.management.appManagementModal.resume" />
                    </Button>
                  </div>
                </Section>
              ) : null}
              <DangerZone
                title={adminIntl.formatMessage({
                  id: "admin.apps.management.appManagementModal.dangerZone",
                })}
                rows={[
                  ...(suspended
                    ? []
                    : [
                        {
                          key: "suspend",
                          title: adminIntl.formatMessage({
                            id: "admin.apps.management.appManagementModal.suspendApp",
                          }),
                          description: adminIntl.formatMessage({
                            id: "admin.apps.management.appManagementModal.temporarilyDisableThisAppWithoutUninstallin",
                          }),
                          actionLabel: adminIntl.formatMessage({
                            id: "admin.apps.management.appManagementModal.suspend",
                          }),
                          disabled: pending,
                          loading: lifecycleLoading,
                          onAction: () => runLifecycleAction("suspend"),
                          confirm: {
                            title: adminIntl.formatMessage(
                              { id: "admin.apps.management.appManagementModal.suspendTitle" },
                              { name: loaded.displayName },
                            ),
                            content: adminIntl.formatMessage({
                              id: "admin.apps.management.appManagementModal.theAppAndItsIntegrationsWillStopWorkingU",
                            }),
                            okText: adminIntl.formatMessage({
                              id: "admin.apps.management.appManagementModal.suspendApp",
                            }),
                          },
                        },
                      ]),
                  {
                    key: "uninstall",
                    title: adminIntl.formatMessage({
                      id: "admin.apps.management.appManagementModal.uninstallApp",
                    }),
                    description: adminIntl.formatMessage({
                      id: "admin.apps.management.appManagementModal.removeThisAppAndRevokeItsAccessToTheSto",
                    }),
                    actionLabel: adminIntl.formatMessage({
                      id: "admin.apps.management.appManagementModal.uninstall",
                    }),
                    disabled: pending,
                    loading: lifecycleLoading,
                    onAction: () => runLifecycleAction("uninstall"),
                    confirm: {
                      title: adminIntl.formatMessage(
                        { id: "admin.apps.management.appManagementModal.uninstallTitle" },
                        { name: loaded.displayName },
                      ),
                      content: adminIntl.formatMessage({
                        id: "admin.apps.management.appManagementModal.theAppWillLoseAccessToThisProjectAndItsI",
                      }),
                      okText: adminIntl.formatMessage({
                        id: "admin.apps.management.appManagementModal.uninstallApp",
                      }),
                    },
                  },
                ]}
              />
            </>
          ) : (
            <Flex justify="end">
              <Button
                disabled={loaded.runtimeStatus !== AppRuntimeStatus.Ready}
                loading={installing}
                onClick={confirmInstall}
                type="primary"
              >
                <FormattedMessage id="admin.apps.management.appManagementModal.installApp" />
              </Button>
            </Flex>
          )}
        </div>
      )}
    </EntityDetailModalShell>
  );
};
