"use client";

import { useMutation } from "@apollo/client/react";
import type { ApiNotificationTemplateUpdateInput } from "@/graphql/types";
import { NOTIFICATION_TEMPLATE_UPDATE_MUTATION } from "../graphql";
import type {
  NotificationTemplateUpdateMutationData,
  NotificationTemplateUpdateMutationVariables,
} from "../graphql/operation-types";

export function useUpdateNotificationTemplate() {
  const [mutate, mutation] = useMutation<
    NotificationTemplateUpdateMutationData,
    NotificationTemplateUpdateMutationVariables
  >(NOTIFICATION_TEMPLATE_UPDATE_MUTATION);

  return {
    updateTemplate: async (input: ApiNotificationTemplateUpdateInput) => {
      const result = await mutate({
        variables: { input },
        awaitRefetchQueries: true,
      });
      const payload = result.data?.notificationsMutation.notificationConfigurationUpdate;
      const operation = payload?.operationResults[0];

      return {
        data: operation?.template ?? null,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    loading: mutation.loading,
    error: mutation.error ?? null,
    reset: mutation.reset,
  };
}
