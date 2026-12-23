/**
 * @e2eScope Apps
 * @e2e UI-apps — List the available apps with their status
 * @e2e UI-apst — Report every state of an app
 * @e2e UI-apcm — Comment on the history of an app and open all of it
 * @e2e UI-aper — Report apps that did not load
 */
"use client";

import { AppTable } from "@/domains/apps/management/components";
import { useAppsManagement } from "@/domains/apps/management/hooks";
import { useAppManagementModal } from "@/domains/apps/management/modals";
import { DataLayout } from "@/layouts/data";
import { ErrorState } from "zaytra/admin";
import { FormattedMessage, useIntl } from "react-intl";

export default function SystemAppsPage() {
  const adminIntl = useIntl();
  const { apps, loading, error } = useAppsManagement();
  const { push: openAppModal } = useAppManagementModal();

  return (
    <DataLayout
      fullWidth
      name="apps"
      title={adminIntl.formatMessage({ id: "admin.system.apps.page.apps" })}
    >
      {error ? (
        <ErrorState
          description={error.message}
          title={<FormattedMessage id="admin.system.apps.page.unableToLoadApps" />}
          testId="system-apps-error"
        />
      ) : (
        <AppTable
          apps={apps}
          loading={loading}
          empty={<FormattedMessage id="admin.system.apps.page.noAppsAreAvailableForThisProject" />}
          onOpen={(app) => openAppModal({ appCode: app.code })}
        />
      )}
    </DataLayout>
  );
}
