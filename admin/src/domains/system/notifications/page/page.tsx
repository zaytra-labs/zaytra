"use client";

import { createStyles } from "antd-style";
import { useRouter } from "next/navigation";
import type { ApiAppWhereInput } from "@/graphql/types";
import { AppRow, AppRowSkeleton } from "@/domains/apps/management/components";
import { useAppsManagement } from "@/domains/apps/management/hooks";
import { useAppManagementModal } from "@/domains/apps/management/modals";
import { DataLayout } from "@/layouts/data";
import { usePathParams } from "@/registry";
import { ItemTile, ItemTileDivider } from "@/ui-kit/item-tile";
import { Section } from "zaytra/admin";
import { useIntl, FormattedMessage } from "react-intl";
import { EmptyState, ErrorState } from "zaytra/admin";

const DELIVERY_APPS_WHERE = {
  installed: { _eq: true },
  capabilities: { _contains: "notifications" },
} satisfies ApiAppWhereInput;

const useStyles = createStyles(({ token }) => ({
  content: {
    width: "100%",
    maxWidth: 820,
    marginInline: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 16,
    paddingBottom: 16,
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
    minHeight: 64,
    paddingInline: token.padding,
  },
}));

export default function NotificationSettingsPage() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const router = useRouter();
  const { resolvePath } = usePathParams();
  const { apps, loading, error } = useAppsManagement(DELIVERY_APPS_WHERE);
  const { push: openAppModal } = useAppManagementModal();
  const deliveryApps = apps.filter((app) =>
    app.capabilities.some(
      (capability) =>
        capability.key === "notifications" &&
        capability.operations.some((operation) => operation.name === "deliver"),
    ),
  );

  return (
    <DataLayout
      fullWidth
      name="notifications"
      title={adminIntl.formatMessage({
        id: "admin.system.notifications.page.notifications",
      })}
    >
      <main className={styles.content}>
        {error ? (
          <ErrorState
            description={error.message}
            title={
              <FormattedMessage id="admin.system.notifications.page.unableToLoadMessageDeliveryApps" />
            }
            testId="notifications-apps-error"
          />
        ) : null}

        <Section
          flush
          title={adminIntl.formatMessage({
            id: "admin.system.notifications.page.messageDelivery",
          })}
        >
          {loading && deliveryApps.length === 0 ? (
            <ul className={styles.appList}>
              <AppRowSkeleton />
            </ul>
          ) : deliveryApps.length > 0 ? (
            <ul className={styles.appList}>
              {deliveryApps.map((app) => (
                <AppRow
                  app={app}
                  key={app.code}
                  onOpen={() => openAppModal({ appCode: app.code })}
                />
              ))}
            </ul>
          ) : (
            <div className={styles.state}>
              <EmptyState
                title={
                  <FormattedMessage id="admin.system.notifications.page.noDeliveryAppsAreInstalled" />
                }
                variant="plain"
              />
            </div>
          )}
        </Section>

        <Section flush>
          <ItemTile
            variant="row"
            ariaLabel={adminIntl.formatMessage({
              id: "admin.system.notifications.page.openUserNotifications",
            })}
            description={
              <FormattedMessage id="admin.system.notifications.page.notifyUsersAboutAccountEvents" />
            }
            onClick={() =>
              router.push(resolvePath("/:orgName/:projectName/system/notifications/users"))
            }
            title={adminIntl.formatMessage({
              id: "admin.system.notifications.page.userNotifications",
            })}
          />
          <ItemTileDivider />
          <ItemTile
            variant="row"
            ariaLabel={adminIntl.formatMessage({
              id: "admin.system.notifications.page.openStaffNotifications",
            })}
            description={
              <FormattedMessage id="admin.system.notifications.page.notifyStaffMembersAboutProjectEvents" />
            }
            onClick={() =>
              router.push(resolvePath("/:orgName/:projectName/system/notifications/staff"))
            }
            title={adminIntl.formatMessage({
              id: "admin.system.notifications.page.staffNotifications",
            })}
          />
        </Section>
      </main>
    </DataLayout>
  );
}
