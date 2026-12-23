"use client";

import { useApolloClient } from "@apollo/client/react";
import { useRef, useState } from "react";
import type { ApiNotificationPreviewInput } from "@/graphql/types";
import { NOTIFICATION_TEMPLATE_PREVIEW_QUERY } from "../graphql";
import type {
  NotificationTemplatePreviewQueryData,
  NotificationTemplatePreviewQueryVariables,
} from "../graphql/operation-types";

export function useNotificationTemplatePreview() {
  const client = useApolloClient();
  const version = useRef(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<Error | null>(null);
  return {
    previewTemplate: async (input: ApiNotificationPreviewInput) => {
      const current = ++version.current;
      setLoading(true);
      setError(null);
      try {
        const { data } = await client.query<
          NotificationTemplatePreviewQueryData,
          NotificationTemplatePreviewQueryVariables
        >({
          query: NOTIFICATION_TEMPLATE_PREVIEW_QUERY,
          variables: { input },
          fetchPolicy: "no-cache",
          context: { queryDeduplication: false },
        });
        if (version.current !== current) {
          return null;
        }
        return {
          data: data?.notificationPreview.preview ?? null,
          userErrors: data?.notificationPreview.userErrors ?? [],
        };
      } catch (cause) {
        if (version.current === current) {
          setError(cause instanceof Error ? cause : new Error(String(cause)));
        }
        return null;
      } finally {
        if (version.current === current) {
          setLoading(false);
        }
      }
    },
    loading,
    error,
    reset: () => {
      ++version.current;
      setLoading(false);
      setError(null);
    },
  };
}
