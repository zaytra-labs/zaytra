"use client";

import { useIntl } from "react-intl";
import { AppInstallationStatus, AppRuntimeStatus } from "@/graphql/types";
import type { ManagementAppListItem } from "../graphql/operation-types";
import { Badge, type BadgeVariant } from "zaytra/admin";

type AppStatus = { variant: BadgeVariant; messageId: string };

const INSTALLATION_STATUSES: Record<
  Exclude<AppInstallationStatus, AppInstallationStatus.Active | AppInstallationStatus.Uninstalled>,
  AppStatus
> = {
  [AppInstallationStatus.Installing]: {
    variant: "info",
    messageId: "admin.apps.management.appRow.installing",
  },
  [AppInstallationStatus.InstallFailed]: {
    variant: "error",
    messageId: "admin.apps.management.appRow.installFailed",
  },
  [AppInstallationStatus.PendingConsent]: {
    variant: "warning",
    messageId: "admin.apps.management.appRow.pendingConsent",
  },
  [AppInstallationStatus.Resuming]: {
    variant: "info",
    messageId: "admin.apps.management.appRow.resuming",
  },
  [AppInstallationStatus.Suspended]: {
    variant: "muted",
    messageId: "admin.apps.management.appRow.suspended",
  },
  [AppInstallationStatus.Suspending]: {
    variant: "info",
    messageId: "admin.apps.management.appRow.suspending",
  },
  [AppInstallationStatus.Uninstalling]: {
    variant: "info",
    messageId: "admin.apps.management.appRow.uninstalling",
  },
  [AppInstallationStatus.UninstallFailed]: {
    variant: "error",
    messageId: "admin.apps.management.appRow.uninstallFailed",
  },
  [AppInstallationStatus.Updating]: {
    variant: "info",
    messageId: "admin.apps.management.appRow.updating",
  },
  [AppInstallationStatus.UpdateFailed]: {
    variant: "error",
    messageId: "admin.apps.management.appRow.updateFailed",
  },
};

const READINESS_STATUSES: Record<string, AppStatus> = {
  READY: {
    variant: "success",
    messageId: "admin.apps.management.appRow.ready",
  },
  NOT_CONFIGURED: {
    variant: "warning",
    messageId: "admin.apps.management.appRow.notConfigured",
  },
  CHECKING: {
    variant: "info",
    messageId: "admin.apps.management.appRow.checking",
  },
  INVALID: {
    variant: "error",
    messageId: "admin.apps.management.appRow.invalid",
  },
  UNAVAILABLE: {
    variant: "warning",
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
    return { variant: "secondary", messageId: "admin.apps.management.appRow.installed" };
  }
  return {
    variant: "muted",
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
    <Badge variant={status.variant} className={className}>
      {intl.formatMessage({ id: status.messageId })}
    </Badge>
  );
}
