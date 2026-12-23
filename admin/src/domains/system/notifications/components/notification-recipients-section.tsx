"use client";

import { useIntl } from "react-intl";
import type { ApiStaffNotificationRecipient } from "@/graphql/types";
import { Avatar, AvatarFallback, DataTable, Section, Text } from "zaytra/admin";

export function NotificationRecipientsSection({
  recipients,
  loading,
}: {
  recipients: ApiStaffNotificationRecipient[];
  loading: boolean;
}) {
  const intl = useIntl();
  const label = (id: string) =>
    intl.formatMessage({ id: `admin.system.notifications.notificationRecipientsSection.${id}` });

  return (
    <Section variant="plain" title={label("recipients")}>
      <DataTable
        label={label("recipients")}
        rows={recipients}
        rowKey={(recipient) => recipient.id}
        loading={loading}
        empty={label("empty")}
        columns={[
          {
            key: "recipient",
            label: label("recipient"),
            className: "w-[40%]",
            render: (recipient) => (
              <span className="flex min-w-0 items-center gap-2">
                <Avatar>
                  <AvatarFallback>{recipient.name.slice(0, 1).toUpperCase()}</AvatarFallback>
                </Avatar>
                <Text truncate>
                  {recipient.name} · {recipient.email}
                </Text>
              </span>
            ),
          },
          {
            key: "events",
            label: label("events"),
            className: "whitespace-normal",
            render: (recipient) => recipient.eventKeys.join(", "),
          },
        ]}
      />
    </Section>
  );
}
