"use client";

import { Switch } from "antd";
import type { ApiGenericUserError, ApiNotificationDefinition } from "@/graphql/types";
import { ItemTile, ItemTileDivider } from "@/ui-kit/item-tile";
import { Section } from "zaytra/admin";
import { useToast } from "zaytra/admin";
import { useIntl } from "react-intl";

export type NotificationDefinitionSummary = Pick<
  ApiNotificationDefinition,
  "key" | "title" | "optional" | "enabled" | "allowedChannels" | "variables"
>;

export interface NotificationSectionProps {
  title: string;
  definitions: NotificationDefinitionSummary[];
  updatingKeys: ReadonlySet<string>;
  onOpen: (definition: NotificationDefinitionSummary) => void;
  onToggle: (
    definition: NotificationDefinitionSummary,
    enabled: boolean,
  ) => Promise<{ userErrors: ApiGenericUserError[] }>;
}

/** Definitions are declared by services: the section lists them in API order. */
export function NotificationSection({
  title,
  definitions,
  updatingKeys,
  onOpen,
  onToggle,
}: NotificationSectionProps) {
  const adminIntl = useIntl();
  const toast = useToast();

  const toggle = async (definition: NotificationDefinitionSummary, enabled: boolean) => {
    try {
      const result = await onToggle(definition, enabled);
      toast.userErrors(
        result.userErrors,
        "admin.system.notifications.notificationSection.toggleFailed",
      );
    } catch {
      toast.error("admin.system.notifications.notificationSection.toggleFailed");
    }
  };

  return (
    <Section flush title={title}>
      {definitions.map((definition, index) => {
        const updating = updatingKeys.has(definition.key);

        return (
          <div key={definition.key}>
            <ItemTile
              variant="row"
              ariaLabel={adminIntl.formatMessage(
                {
                  id: "admin.system.domains.system.notifications.components.notification.section.open.item",
                },
                { item: definition.title },
              )}
              control={
                definition.optional ? (
                  <Switch
                    aria-label={adminIntl.formatMessage(
                      {
                        id: "admin.system.domains.system.notifications.components.notification.section.enable.item",
                      },
                      { item: definition.title },
                    )}
                    checked={definition.enabled}
                    disabled={updating}
                    loading={updating}
                    onChange={(enabled) => void toggle(definition, enabled)}
                  />
                ) : undefined
              }
              description={definition.key}
              onClick={() => onOpen(definition)}
              title={definition.title}
            />
            {index < definitions.length - 1 ? <ItemTileDivider /> : null}
          </div>
        );
      })}
    </Section>
  );
}
