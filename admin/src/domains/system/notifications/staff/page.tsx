/**
 * @e2eScope Notifications
 * @e2e UI-nstf — Show the staff notifications and their recipients
 */
"use client";

import { useIntl } from "react-intl";
import { NotificationAudience } from "@/graphql/types";
import {
  NotificationRecipientsSection,
  NotificationSection,
  NotificationsLayout,
} from "../components";
import { useNotificationSettings } from "../hooks";

/** Notifications of staff members and who receives them. */
export default function StaffNotificationsPage() {
  const intl = useIntl();
  const label = (id: string) => intl.formatMessage({ id: `admin.system.notifications.page.${id}` });
  const settings = useNotificationSettings();

  return (
    <NotificationsLayout audience={NotificationAudience.Staff}>
      <NotificationSection
        audience={NotificationAudience.Staff}
        title={label("staffNotifications")}
        description={label("notifyStaffMembersAboutProjectEvents")}
        settings={settings}
      />
      <NotificationRecipientsSection
        recipients={settings.staffRecipients}
        loading={settings.loading}
      />
    </NotificationsLayout>
  );
}
