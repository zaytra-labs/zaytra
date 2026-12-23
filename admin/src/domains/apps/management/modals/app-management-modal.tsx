/**
 * @e2eScope Apps
 * @e2e UI-aplc — Install, suspend, resume and uninstall an app
 */
"use client";

import { AppReadinessTag } from "../components/app-readiness";
import { AppStatusTag } from "../components/app-status-tag";
import { useCheckAppReadiness } from "../hooks/use-check-app-readiness";
import { useMemo, useState } from "react";
import { LuChevronDown } from "react-icons/lu";
import { Timeline } from "@/ui-kit/timeline";
import {
  LuActivity,
  LuCircleCheck,
  LuCircleMinus,
  LuDownload,
  LuChevronLeft,
  LuChevronRight,
  LuCodeXml,
  LuExternalLink,
  LuRefreshCw,
  LuShieldCheck,
  LuTrash2,
} from "react-icons/lu";
import {
  AppInstallationStatus,
  AppLifecycleOperationStatus,
  AppRuntimeStatus,
} from "@/graphql/types";
import { EntityDetailModalShell, useModalStackContext } from "@/layouts/modals";
import { AuditTimeline, EntityAuditMetadata } from "@/domains/audit";
import { usePathParams } from "@/registry";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
  Section,
  Text,
  Button,
  Paragraph,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Badge,
  useToast,
  useConfirm,
  DangerZone,
  EmptyState,
  Avatar,
  AvatarImage,
  cn,
} from "zaytra/admin";
import { createExtensionPath } from "../../runtime/extension-route";
import type { ManagementAppListItem } from "../graphql/operation-types";
import { useAppLifecycleActions, useAppsManagement, useInstallApp } from "../hooks";
import type { AppManagementModalPayload } from "../modals";
import { FormattedMessage, useIntl } from "react-intl";
import type { IntlShape } from "react-intl";

const PENDING_STATUSES = new Set<AppInstallationStatus>([
  AppInstallationStatus.Installing,
  AppInstallationStatus.PendingConsent,
  AppInstallationStatus.Resuming,
  AppInstallationStatus.Suspending,
  AppInstallationStatus.Uninstalling,
  AppInstallationStatus.Updating,
]);

const PERMISSIONS_PAGE_SIZE = 5;

const styles = {
  content: "flex flex-col shrink-0 gap-6",
  summary: "flex items-center gap-4",
  avatar: "flex-none rounded-lg",
  summaryCopy: "flex flex-1 flex-col min-w-0",
  appName: "text-base leading-[1.5]",
  meta: "text-xs",
  description: "m-0 mt-2 text-muted-foreground",
  rows: "flex flex-col gap-3",
  permissionHeader: "flex items-center justify-between gap-2",
  permissionList: "border border-border rounded-lg overflow-hidden",
  permissionListPaged: "min-h-50",
  permissionRow:
    "flex items-center gap-2 box-border h-10 px-3 [&_+_&]:border-t [&_+_&]:border-t-border",
  permissionIcon: "flex-none size-4 text-muted-foreground",
  permissionScope: "flex-1 min-w-0 font-mono text-xs",
  permissionTag: "me-0",
  accessRow: "flex items-start gap-3 py-3 px-4 rounded-lg bg-muted",
  accessIcon: "flex-none size-4.5 mt-px",
  accessCopy: "flex flex-1 flex-col min-w-0",
  accessName: "text-xs",
  accessDescription: "text-muted-foreground text-xs",
  surface: "flex items-center justify-between gap-3 py-3 px-4 border border-border rounded-lg",
  surfaceName: "flex items-center gap-2",
  timeline: "mt-2",
  timelineEntry:
    "grid grid-cols-[minmax(0,_1fr)_auto] items-start gap-4 w-full min-w-0 max-[701px]:grid-cols-[minmax(0,_1fr)]",
  timelineCopy: "flex flex-col items-start min-w-0",
  timelineMeta: "items-end max-[701px]:items-start",
  timelineStatus: "me-0",
  timelineDate: "text-xs whitespace-nowrap",
  controlRow: "flex items-center justify-between gap-6",
  controlCopy: "flex flex-col min-w-0",
};

const formatLabel = (value: string) =>
  value
    .replace(/([a-z])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .replaceAll("_", " ")
    .replaceAll(".", " · ")
    .replace(/\b\w/g, (character) => character.toUpperCase());

const formatDate = (intl: IntlShape, value?: string | null) =>
  value
    ? new Intl.DateTimeFormat(intl.locale, {
        dateStyle: "medium",
        timeStyle: "short",
      }).format(new Date(value))
    : intl.formatMessage({ id: "admin.apps.management.appManagementModal.inProgress" });

const getOperationVariant = (status: AppLifecycleOperationStatus) => {
  if (status === AppLifecycleOperationStatus.Succeeded) {
    return "success" as const;
  }
  if (status === AppLifecycleOperationStatus.Failed) {
    return "error" as const;
  }
  return "info" as const;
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
  const version = app.installation?.installedVersion ?? app.version;

  return (
    <Section>
      <div className={styles.summary}>
        <Avatar className={cn("size-10 rounded-md", styles.avatar)}>
          <AvatarImage src={app.icon.url} alt={app.icon.alt} />
        </Avatar>
        <div className={styles.summaryCopy}>
          <Text strong className={styles.appName}>
            {app.displayName}
          </Text>
          <div className="flex gap-2 items-center flex-wrap">
            <Text tone="secondary" className={styles.meta}>
              <FormattedMessage id="admin.apps.management.appManagementModal.version" /> {version}
            </Text>
            <AppStatusTag app={app} />
          </div>
        </div>
        <div className="flex gap-2 flex-wrap">
          {app.installation?.status === AppInstallationStatus.Active ? (
            <Button
              variant="outline"
              size="sm"
              type="button"
              disabled={!check.allowed}
              loading={check.loading}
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
            <Button variant="outline" size="sm" asChild>
              <a href={openHref}>
                <LuExternalLink aria-hidden />
                <FormattedMessage id="admin.apps.management.appManagementModal.open" />
              </a>
            </Button>
          ) : null}
        </div>
      </div>
      <Paragraph className={styles.description}>{app.description}</Paragraph>
    </Section>
  );
}

function PermissionList({ app }: { app: ManagementAppListItem }) {
  const adminIntl = useIntl();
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
        <div className="flex gap-2 items-center">
          <Text strong>
            {app.installed ? (
              <FormattedMessage id="admin.apps.management.appManagementModal.grantedPermissions" />
            ) : (
              <FormattedMessage id="admin.apps.management.appManagementModal.requestedPermissions" />
            )}
          </Text>
          <Badge variant="secondary">{permissions.length}</Badge>
        </div>
        {pageCount > 1 ? (
          <div className="flex gap-1">
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={adminIntl.formatMessage({
                id: "admin.apps.management.appManagementModal.previousPage",
              })}
              disabled={currentPage === 0}
              onClick={() => setPage(currentPage - 1)}
            >
              <LuChevronLeft aria-hidden />
            </Button>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={adminIntl.formatMessage({
                id: "admin.apps.management.appManagementModal.nextPage",
              })}
              disabled={currentPage === pageCount - 1}
              onClick={() => setPage(currentPage + 1)}
            >
              <LuChevronRight aria-hidden />
            </Button>
          </div>
        ) : null}
      </div>
      <div className={cn(styles.permissionList, pageCount > 1 && styles.permissionListPaged)}>
        {visiblePermissions.map(({ granted, scope }) => (
          <div className={styles.permissionRow} key={scope}>
            <LuShieldCheck aria-hidden className={styles.permissionIcon} />
            <Text truncate className={styles.permissionScope}>
              {scope}
            </Text>
            {app.installed && !granted ? (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Badge variant="secondary" className={styles.permissionTag}>
                    <FormattedMessage id="admin.apps.management.appManagementModal.notGranted" />
                  </Badge>
                </TooltipTrigger>
                <TooltipContent>
                  <FormattedMessage id="admin.apps.management.appManagementModal.permissionRequestedButNotGranted" />
                </TooltipContent>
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

  return (
    <Section
      variant="plain"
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
          <div className="flex gap-2 flex-wrap">
            {app.installation.readiness
              .filter((item) => item.capability !== null)
              .map((item) => (
                <AppReadinessTag key={item.capability} readiness={item} />
              ))}
          </div>
        ) : null}

        {app.permissions.length === 0 ? (
          <EmptyState
            title={
              <span className={styles.surfaceName}>
                <LuShieldCheck aria-hidden />
                <FormattedMessage id="admin.apps.management.appManagementModal.thisAppDoesNotRequestAdditionalPermissions" />
              </span>
            }
          />
        ) : null}

        <div className={styles.surface}>
          <span className={styles.surfaceName}>
            <LuCodeXml aria-hidden />
            <Text strong>
              <FormattedMessage id="admin.apps.management.appManagementModal.adminApi" />
            </Text>
          </span>
          <Badge variant={app.graphql.admin ? "success" : "muted"}>
            {app.graphql.admin ? (
              <FormattedMessage id="admin.apps.management.appManagementModal.enabled" />
            ) : (
              <FormattedMessage id="admin.apps.management.appManagementModal.disabled" />
            )}
          </Badge>
        </div>

        {app.capabilities.map((capability) => (
          <div className={styles.accessRow} key={capability.key}>
            <LuActivity aria-hidden className={styles.accessIcon} />
            <div className={styles.accessCopy}>
              <Text strong className={styles.accessName}>
                {formatLabel(capability.key)}
              </Text>
              <Text className={styles.accessDescription}>
                {capability.operations.map(({ name }) => formatLabel(name)).join(", ") ||
                  adminIntl.formatMessage({
                    id: "admin.apps.management.appManagementModal.noOperationsDeclared",
                  })}
              </Text>
            </div>
            <Badge variant="muted">{formatLabel(capability.assignmentMode)}</Badge>
          </div>
        ))}
      </div>
    </Section>
  );
}

function AppHistory({ app }: { app: ManagementAppListItem }) {
  const adminIntl = useIntl();
  const installation = app.installation;
  if (!installation) {
    return null;
  }

  const operations = installation.lifecycleOperations.edges.map(({ node }) => node);

  return (
    <Section
      variant="plain"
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
            key: operation.id,
            variant: getOperationVariant(operation.status),
            icon:
              operation.status === AppLifecycleOperationStatus.Succeeded ? (
                <LuCircleCheck aria-hidden />
              ) : undefined,
            content: (
              <div className={styles.timelineEntry}>
                <div className={styles.timelineCopy}>
                  <Text strong>{formatLabel(operation.type)}</Text>
                  <Text tone="secondary">
                    <FormattedMessage id="admin.apps.management.appManagementModal.version" />{" "}
                    {operation.targetVersion}
                  </Text>
                  {operation.error ? <Text tone="danger">{operation.error.message}</Text> : null}
                </div>
                <div className={cn(styles.timelineCopy, styles.timelineMeta)}>
                  <Badge
                    variant={getOperationVariant(operation.status)}
                    className={styles.timelineStatus}
                  >
                    {formatLabel(operation.status)}
                  </Badge>
                  <Text tone="secondary" className={styles.timelineDate}>
                    {formatDate(
                      adminIntl,
                      operation.completedAt ?? operation.startedAt ?? operation.createdAt,
                    )}
                  </Text>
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

      <Collapsible>
        <CollapsibleTrigger className="group flex w-full items-center gap-3 rounded-md px-4 py-3 text-left text-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50">
          <LuChevronDown className="size-3 transition-transform duration-200 group-data-[state=closed]:-rotate-90" />
          {adminIntl.formatMessage({
            id: "admin.apps.management.appManagementModal.technicalDetails",
          })}
        </CollapsibleTrigger>
        <CollapsibleContent className="px-4 pb-4 pl-10">
          <div className="flex flex-col gap-2">
            <Text>
              <FormattedMessage id="admin.apps.management.appManagementModal.installationId" />{" "}
              <Text code>{installation.id}</Text>
            </Text>
            <Text>
              <FormattedMessage id="admin.apps.management.appManagementModal.status" />{" "}
              <Text code>{installation.status}</Text>
            </Text>
            <Text>
              <FormattedMessage id="admin.apps.management.appManagementModal.health" />{" "}
              <Text code>{installation.healthStatus}</Text>
            </Text>
            <Text>
              <FormattedMessage id="admin.apps.management.appManagementModal.updated" />{" "}
              {formatDate(adminIntl, installation.updatedAt)}
            </Text>
          </div>
        </CollapsibleContent>
      </Collapsible>
    </Section>
  );
}

export const AppManagementModal = () => {
  const adminIntl = useIntl();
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
    toast.info(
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
    toast.info(adminIntl.formatMessage({ id: startedMessageId }, { name: app.displayName }));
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
                  variant="card"
                  title={adminIntl.formatMessage({
                    id: "admin.apps.management.appManagementModal.appControls",
                  })}
                >
                  <div className={styles.controlRow}>
                    <div className={styles.controlCopy}>
                      <Text strong>
                        <FormattedMessage id="admin.apps.management.appManagementModal.resumeApp" />
                      </Text>
                      <Text tone="secondary">
                        <FormattedMessage id="admin.apps.management.appManagementModal.restoreThisAppAndItsProjectAccess" />
                      </Text>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      type="button"
                      disabled={pending}
                      loading={lifecycleLoading}
                      onClick={() => void runLifecycleAction("resume")}
                    >
                      {lifecycleLoading ? null : <LuRefreshCw aria-hidden />}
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
                          icon: <LuCircleMinus />,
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
                    icon: <LuTrash2 />,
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
            <div className="flex justify-end">
              <Button
                type="button"
                disabled={loaded.runtimeStatus !== AppRuntimeStatus.Ready}
                loading={installing}
                onClick={confirmInstall}
              >
                {installing ? null : <LuDownload aria-hidden />}
                <FormattedMessage id="admin.apps.management.appManagementModal.installApp" />
              </Button>
            </div>
          )}
        </div>
      )}
    </EntityDetailModalShell>
  );
};
