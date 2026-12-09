"use client";

import type { ApiStaffNotificationRecipient } from "@/graphql/types";
import { ItemTile, ItemTileDivider } from "@/ui-kit/item-tile";
import { Section } from "zaytra/admin";
import { useIntl } from "react-intl";

export function NotificationRecipientsSection({
  recipients,
}: {
  recipients: ApiStaffNotificationRecipient[];
}) {
  const adminIntl = useIntl();

  return (
    <Section
      flush
      title={adminIntl.formatMessage({
        id: "admin.system.notifications.notificationRecipientsSection.recipients",
      })}
    >
      {recipients.map((recipient, index) => (
        <div key={recipient.id}>
          <ItemTile
            variant="row"
            description={recipient.eventKeys.join(", ")}
            title={adminIntl.formatMessage(
              { id: "admin.system.notifications.notificationRecipientsSection.value0Value1" },
              { value0: recipient.name, value1: recipient.email },
            )}
          />
          {index < recipients.length - 1 ? <ItemTileDivider /> : null}
        </div>
      ))}
    </Section>
  );
}
