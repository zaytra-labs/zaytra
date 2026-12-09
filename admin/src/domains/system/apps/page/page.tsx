"use client";

import { type ReactNode } from "react";
import { createStyles } from "antd-style";
import type { ManagementAppListItem } from "@/domains/apps/management/graphql/operation-types";
import { AppRow, AppRowSkeleton } from "@/domains/apps/management/components";
import { useAppsManagement } from "@/domains/apps/management/hooks";
import { useAppManagementModal } from "@/domains/apps/management/modals";
import { DataLayout } from "@/layouts/data";
import { Section } from "zaytra/admin";
import { FormattedMessage, useIntl } from "react-intl";
import { EmptyState, ErrorState } from "zaytra/admin";

const useStyles = createStyles(({ token }) => ({
  content: {
    display: "flex",
    flexDirection: "column",
    width: "100%",
    maxWidth: 820,
    marginInline: "auto",
    paddingBottom: 40,
  },
  appList: {
    margin: 0,
    padding: 0,
    listStyle: "none",
  },
  state: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    minHeight: 128,
    padding: token.paddingLG,
  },
}));

function AppPaper({
  apps,
  emptyDescription,
  loading,
  renderApp,
}: {
  apps: ManagementAppListItem[];
  emptyDescription: string;
  loading: boolean;
  renderApp: (app: ManagementAppListItem) => ReactNode;
}) {
  const { styles } = useStyles();

  return (
    <Section flush>
      {loading && apps.length === 0 ? (
        <ul className={styles.appList}>
          <AppRowSkeleton />
        </ul>
      ) : apps.length > 0 ? (
        <ul className={styles.appList}>{apps.map((app) => renderApp(app))}</ul>
      ) : (
        <div className={styles.state}>
          <EmptyState title={emptyDescription} />
        </div>
      )}
    </Section>
  );
}

export default function SystemAppsPage() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const { apps, loading, error } = useAppsManagement();
  const { push: openAppModal } = useAppManagementModal();

  return (
    <DataLayout
      fullWidth
      name="apps"
      title={adminIntl.formatMessage({ id: "admin.system.apps.page.apps" })}
    >
      <main className={styles.content}>
        {error ? (
          <ErrorState
            description={error.message}
            title={<FormattedMessage id="admin.system.apps.page.unableToLoadApps" />}
            testId="system-apps-error"
          />
        ) : (
          <AppPaper
            apps={apps}
            emptyDescription={adminIntl.formatMessage({
              id: "admin.system.apps.page.noAppsAreAvailableForThisProject",
            })}
            loading={loading}
            renderApp={(app) => (
              <AppRow app={app} key={app.code} onOpen={() => openAppModal({ appCode: app.code })} />
            )}
          />
        )}
      </main>
    </DataLayout>
  );
}
