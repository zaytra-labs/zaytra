"use client";

import { useCallback, useState } from "react";
import { useMutation, useQuery } from "@apollo/client/react";
import type { ApiNotificationDefinition } from "@/graphql/types";
import {
  NOTIFICATION_DEFINITION_SET_ENABLED_MUTATION,
  NOTIFICATION_SETTINGS_QUERY,
} from "../graphql";
import type {
  NotificationDefinitionSetEnabledMutationData,
  NotificationDefinitionSetEnabledMutationVariables,
  NotificationSettingsQueryData,
} from "../graphql/operation-types";

type ToggleableNotificationDefinition = Pick<ApiNotificationDefinition, "key" | "enabled">;

export function useNotificationSettings() {
  const [updatingKeys, setUpdatingKeys] = useState<ReadonlySet<string>>(() => new Set());
  const [definitionOverrides, setDefinitionOverrides] = useState<
    ReadonlyMap<string, Pick<ApiNotificationDefinition, "enabled">>
  >(() => new Map());
  const query = useQuery<NotificationSettingsQueryData>(NOTIFICATION_SETTINGS_QUERY, {
    fetchPolicy: "cache-and-network",
  });
  const [mutate, mutation] = useMutation<
    NotificationDefinitionSetEnabledMutationData,
    NotificationDefinitionSetEnabledMutationVariables
  >(NOTIFICATION_DEFINITION_SET_ENABLED_MUTATION);

  const setDefinitionEnabled = useCallback(
    async (definition: ToggleableNotificationDefinition, enabled: boolean) => {
      setUpdatingKeys((current) => new Set(current).add(definition.key));
      setDefinitionOverrides((current) => {
        const next = new Map(current);
        next.set(definition.key, {
          enabled,
        });
        return next;
      });

      try {
        const result = await mutate({
          variables: {
            input: {
              key: definition.key,
              enabled,
            },
          },
          optimisticResponse: {
            notificationsMutation: {
              notificationConfigurationUpdate: {
                operationResults: [
                  {
                    definitionSetting: {
                      definitionKey: definition.key,
                      enabled,
                      updatedAt: new Date().toISOString(),
                    },
                    errors: [],
                  },
                ],
                userErrors: [],
              },
            },
          },
          update: (cache, { data }) => {
            const payload = data?.notificationsMutation.notificationConfigurationUpdate;
            const setting = payload?.operationResults[0]?.definitionSetting;
            if (!setting || payload.userErrors.length > 0) {
              return;
            }

            const current = cache.readQuery<NotificationSettingsQueryData>({
              query: NOTIFICATION_SETTINGS_QUERY,
            });
            if (!current) {
              return;
            }

            cache.writeQuery<NotificationSettingsQueryData>({
              query: NOTIFICATION_SETTINGS_QUERY,
              data: {
                notificationsQuery: {
                  ...current.notificationsQuery,
                  definitions: current.notificationsQuery.definitions.map((item) =>
                    item.key === setting.definitionKey
                      ? {
                          ...item,
                          enabled: setting.enabled,
                        }
                      : item,
                  ),
                },
              },
            });
          },
        });
        const payload = result.data?.notificationsMutation.notificationConfigurationUpdate;
        const operation = payload?.operationResults[0];
        const setting = operation?.definitionSetting;

        if (
          !setting ||
          (payload?.userErrors.length ?? 0) > 0 ||
          (operation?.errors.length ?? 0) > 0
        ) {
          setDefinitionOverrides((current) => {
            const next = new Map(current);
            next.set(definition.key, definition);
            return next;
          });
        } else {
          setDefinitionOverrides((current) => {
            const next = new Map(current);
            next.set(definition.key, {
              enabled: setting.enabled,
            });
            return next;
          });
        }

        return {
          setting: setting ?? null,
          userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
        };
      } catch (error) {
        setDefinitionOverrides((current) => {
          const next = new Map(current);
          next.set(definition.key, definition);
          return next;
        });
        throw error;
      } finally {
        setUpdatingKeys((current) => {
          const next = new Set(current);
          next.delete(definition.key);
          return next;
        });
      }
    },
    [mutate],
  );

  return {
    definitions: (query.data?.notificationsQuery.definitions ?? []).map((definition) => {
      const override = definitionOverrides.get(definition.key);
      return override ? { ...definition, ...override } : definition;
    }),
    staffRecipients: query.data?.notificationsQuery.staffRecipients ?? [],
    loading: query.loading,
    error: query.error ?? mutation.error ?? null,
    updatingKeys,
    setDefinitionEnabled,
    refetch: query.refetch,
  };
}
