/**
 * @e2eScope Notifications
 * @e2e SC-nd1a
 * @e2e UI-ntfy — List the user notifications and the message delivery apps
 * @e2e UI-ntls — List the notifications of both audiences and the apps that deliver them
 * @e2e UI-ntld — Load the notification settings again after a failure
 * @e2e UI-ntro — Show the notifications to a project manager without the changes
 */
"use client";

import { FormattedMessage, useIntl } from "react-intl";
import { NotificationAudience, type ApiAppWhereInput } from "@/graphql/types";
import { AppTable } from "@/domains/apps/management/components";
import { useAppsManagement } from "@/domains/apps/management/hooks";
import { useAppManagementModal } from "@/domains/apps/management/modals";
import { ErrorState, Section } from "zaytra/admin";
import { NotificationSection, NotificationsLayout } from "../components";
import { useNotificationSettings } from "../hooks";

const DELIVERY_APPS_WHERE = {
  installed: { _eq: true },
  capabilities: { _contains: "notifications" },
} satisfies ApiAppWhereInput;

/** Notifications of users and the Apps that deliver messages. */
export default function UserNotificationsPage() {
  const intl = useIntl();
  const label = (id: string) => intl.formatMessage({ id: `admin.system.notifications.page.${id}` });
  const settings = useNotificationSettings();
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
    <NotificationsLayout audience={NotificationAudience.User}>
      <Section variant="plain" title={label("messageDelivery")}>
        {error ? (
          <ErrorState
            title={label("unableToLoadMessageDeliveryApps")}
            description={error.message}
            testId="notifications-apps-error"
          />
        ) : (
          <AppTable
            apps={deliveryApps}
            loading={loading}
            empty={
              <FormattedMessage id="admin.system.notifications.page.noDeliveryAppsAreInstalled" />
            }
            onOpen={(app) => openAppModal({ appCode: app.code })}
          />
        )}
      </Section>
      <NotificationSection
        audience={NotificationAudience.User}
        title={label("userNotifications")}
        description={label("notifyUsersAboutAccountEvents")}
        settings={settings}
      />
    </NotificationsLayout>
  );
}
