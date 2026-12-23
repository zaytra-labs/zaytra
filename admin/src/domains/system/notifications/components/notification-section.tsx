"use client";

import { FormattedMessage, useIntl } from "react-intl";
import type { ApiNotificationDefinition, NotificationAudience } from "@/graphql/types";
import { DataTable, ErrorState, Section, Switch, Text, useToast } from "zaytra/admin";
import type { useNotificationSettings } from "../hooks";
import { useNotificationTemplateModal } from "../modals";

export interface NotificationSectionProps {
  audience: NotificationAudience;
  title: string;
  description: string;
  settings: ReturnType<typeof useNotificationSettings>;
}

/** Definitions are declared by services: the section lists them in API order. */
export function NotificationSection({
  audience,
  title,
  description,
  settings,
}: NotificationSectionProps) {
  const intl = useIntl();
  const toast = useToast();
  const { push: openTemplateModal } = useNotificationTemplateModal();
  const definitions = settings.definitions.filter((item) => item.audience === audience);
  const label = (id: string) =>
    intl.formatMessage({ id: `admin.system.notifications.notificationSection.${id}` });

  const toggle = async (definition: Pick<ApiNotificationDefinition, "key" | "enabled">) => {
    try {
      const { userErrors } = await settings.setDefinitionEnabled(definition, !definition.enabled);
      toast.userErrors(userErrors, "admin.system.notifications.notificationSection.toggleFailed");
    } catch {
      toast.error("admin.system.notifications.notificationSection.toggleFailed");
    }
  };

  return (
    <Section variant="plain" title={title} description={description}>
      {settings.error ? (
        <ErrorState
          title={label("unableToLoad")}
          description={settings.error.message}
          onRetry={() => void settings.refetch()}
          testId="notification-page-error"
        />
      ) : null}
      {settings.error && !definitions.length ? null : (
        <DataTable
          label={title}
          rows={definitions}
          rowKey={(definition) => definition.key}
          loading={settings.loading}
          empty={label("empty")}
          onRowClick={(definition) =>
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
          columns={[
            {
              key: "notification",
              label: label("notification"),
              className: "w-[34%]",
              render: (definition) => <Text strong>{definition.title}</Text>,
            },
            {
              key: "key",
              label: label("key"),
              className: "w-[46%]",
              render: (definition) => <code className="font-mono text-xs">{definition.key}</code>,
            },
            {
              key: "enabled",
              label: label("enabled"),
              render: (definition) =>
                definition.optional ? (
                  <Switch
                    checked={definition.enabled}
                    disabled={settings.updatingKeys.has(definition.key)}
                    onCheckedChange={() => void toggle(definition)}
                    aria-label={intl.formatMessage(
                      { id: "admin.system.notifications.notificationSection.enableItem" },
                      { item: definition.title },
                    )}
                  />
                ) : (
                  <Text tone="secondary">
                    <FormattedMessage id="admin.system.notifications.notificationSection.required" />
                  </Text>
                ),
            },
          ]}
        />
      )}
    </Section>
  );
}
