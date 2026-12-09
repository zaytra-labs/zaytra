"use client";

import { Tag } from "antd";
import { useIntl } from "react-intl";
import { AppInstallationStatus, AppRuntimeStatus } from "@/graphql/types";
import type { ManagementAppListItem } from "../graphql/operation-types";

type AppStatus = { color: string; messageId: string };

const INSTALLATION_STATUSES: Record<
  Exclude<AppInstallationStatus, AppInstallationStatus.Active | AppInstallationStatus.Uninstalled>,
  AppStatus
> = {
  [AppInstallationStatus.Installing]: {
    color: "processing",
    messageId: "admin.apps.management.appRow.installing",
  },
  [AppInstallationStatus.InstallFailed]: {
    color: "error",
    messageId: "admin.apps.management.appRow.installFailed",
  },
  [AppInstallationStatus.PendingConsent]: {
    color: "warning",
    messageId: "admin.apps.management.appRow.pendingConsent",
  },
  [AppInstallationStatus.Resuming]: {
    color: "processing",
    messageId: "admin.apps.management.appRow.resuming",
  },
  [AppInstallationStatus.Suspended]: {
    color: "default",
    messageId: "admin.apps.management.appRow.suspended",
  },
  [AppInstallationStatus.Suspending]: {
    color: "processing",
    messageId: "admin.apps.management.appRow.suspending",
  },
  [AppInstallationStatus.Uninstalling]: {
    color: "processing",
    messageId: "admin.apps.management.appRow.uninstalling",
  },
  [AppInstallationStatus.UninstallFailed]: {
    color: "error",
    messageId: "admin.apps.management.appRow.uninstallFailed",
  },
  [AppInstallationStatus.Updating]: {
    color: "processing",
    messageId: "admin.apps.management.appRow.updating",
  },
  [AppInstallationStatus.UpdateFailed]: {
    color: "error",
    messageId: "admin.apps.management.appRow.updateFailed",
  },
};

const READINESS_STATUSES: Record<string, AppStatus> = {
  READY: {
    color: "success",
    messageId: "admin.apps.management.appRow.ready",
  },
  NOT_CONFIGURED: {
    color: "warning",
    messageId: "admin.apps.management.appRow.notConfigured",
  },
  CHECKING: {
    color: "processing",
    messageId: "admin.apps.management.appRow.checking",
  },
  INVALID: {
    color: "error",
    messageId: "admin.apps.management.appRow.invalid",
  },
  UNAVAILABLE: {
    color: "warning",
    messageId: "admin.apps.management.appRow.checkUnavailable",
  },
};

const getAppStatus = (app: ManagementAppListItem): AppStatus => {
  const installationStatus = app.installation?.status;
  if (installationStatus === AppInstallationStatus.Active) {
    const readiness = app.installation?.readiness.find((item) => item.capability === null);
    return READINESS_STATUSES[readiness?.status ?? "UNAVAILABLE"] ?? READINESS_STATUSES.UNAVAILABLE;
  }
  if (installationStatus && installationStatus !== AppInstallationStatus.Uninstalled) {
    return INSTALLATION_STATUSES[installationStatus];
  }
  if (app.installed && installationStatus !== AppInstallationStatus.Uninstalled) {
    return { color: "default", messageId: "admin.apps.management.appRow.installed" };
  }
  return {
    color: "default",
    messageId:
      app.runtimeStatus === AppRuntimeStatus.Ready
        ? "admin.apps.management.appRow.available"
        : "admin.apps.management.appRow.unavailable",
  };
};

export function AppStatusTag({
  app,
  className,
}: {
  app: ManagementAppListItem;
  className?: string;
}) {
  const intl = useIntl();
  const status = getAppStatus(app);
  return (
    <Tag variant="outlined" className={className} color={status.color}>
      {intl.formatMessage({ id: status.messageId })}
    </Tag>
  );
}
