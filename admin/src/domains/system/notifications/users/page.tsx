"use client";

import { createStyles } from "antd-style";
import { useRouter } from "next/navigation";
import { NotificationAudience } from "@/graphql/types";
import { DataLayout } from "@/layouts/data";
import { usePathParams } from "@/registry";
import { NotificationPageState, NotificationSection } from "../components";
import { useNotificationSettings } from "../hooks";
import { useNotificationTemplateModal } from "../modals";
import { useIntl } from "react-intl";

const useStyles = createStyles(() => ({
  content: {
    width: "100%",
    maxWidth: 820,
    marginInline: "auto",
    display: "flex",
    flexDirection: "column",
    gap: 16,
    paddingBottom: 16,
  },
}));

export default function UserNotificationsPage() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const router = useRouter();
  const { resolvePath } = usePathParams();
  const settings = useNotificationSettings();
  const { push: openTemplateModal } = useNotificationTemplateModal();
  const definitions = settings.definitions.filter(
    ({ audience }) => audience === NotificationAudience.User,
  );

  return (
    <DataLayout
      fullWidth
      loading={settings.loading && definitions.length === 0}
      name="user-notifications"
      onBack={() => router.push(resolvePath("/:orgName/:projectName/system/notifications"))}
      title={adminIntl.formatMessage({
        id: "admin.system.notifications.users.page.userNotifications",
      })}
    >
      <main className={styles.content}>
        <NotificationPageState
          error={settings.error}
          loading={settings.loading && definitions.length === 0}
        />
        {definitions.length > 0 ? (
          <NotificationSection
            definitions={definitions}
            onOpen={(definition) =>
              openTemplateModal({
                definitionKey: definition.key,
                title: definition.title,
                allowedChannels: definition.allowedChannels,
                variables: definition.variables,
                onSaved: async () => {
                  await settings.refetch();
                },
              })
            }
            onToggle={settings.setDefinitionEnabled}
            title={adminIntl.formatMessage({
              id: "admin.system.notifications.users.page.definitions",
            })}
            updatingKeys={settings.updatingKeys}
          />
        ) : null}
      </main>
    </DataLayout>
  );
}
