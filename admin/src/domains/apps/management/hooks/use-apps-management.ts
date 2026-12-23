"use client";

import { useEffect, useMemo } from "react";
import { useApolloClient, useQuery } from "@apollo/client/react";
import { AppInstallationStatus, type ApiAppWhereInput } from "@/graphql/types";
import { ADMIN_EXTENSIONS_QUERY } from "../../runtime/extensions-sync";
import { APPS_MANAGEMENT_QUERY } from "../graphql";
import type {
  AppsManagementQueryData,
  AppsManagementQueryVariables,
} from "../graphql/operation-types";

const POLLING_STATUSES = new Set<AppInstallationStatus>([
  AppInstallationStatus.Installing,
  AppInstallationStatus.PendingConsent,
  AppInstallationStatus.Resuming,
  AppInstallationStatus.Suspending,
  AppInstallationStatus.Uninstalling,
  AppInstallationStatus.Updating,
]);

export const useAppsManagement = (where?: ApiAppWhereInput) => {
  const client = useApolloClient();
  const { data, loading, error, refetch, startPolling, stopPolling } = useQuery<
    AppsManagementQueryData,
    AppsManagementQueryVariables
  >(APPS_MANAGEMENT_QUERY, {
    fetchPolicy: "cache-and-network",
    variables: { where },
  });
  const apps = useMemo(() => {
    const sourceApps = data?.apps.edges.map(({ node }) => node) ?? [];

    return [...sourceApps].sort((left, right) => {
      const leftRank =
        left.installation?.status === AppInstallationStatus.Active ? 0 : left.installed ? 1 : 2;
      const rightRank =
        right.installation?.status === AppInstallationStatus.Active ? 0 : right.installed ? 1 : 2;

      return leftRank - rightRank || left.displayName.localeCompare(right.displayName);
    });
  }, [data?.apps.edges]);
  const hasPendingOperation = apps.some(({ installation }) =>
    installation ? POLLING_STATUSES.has(installation.status) : false,
  );

  useEffect(() => {
    if (!hasPendingOperation) {
      return;
    }
    startPolling(2_000);
    return () => {
      stopPolling();
      // The App has now got or lost its pages, its navigation and its slots.
      void client.refetchQueries({ include: [ADMIN_EXTENSIONS_QUERY] });
    };
  }, [client, hasPendingOperation, startPolling, stopPolling]);

  return {
    apps,
    pending: hasPendingOperation,
    loading,
    error: error ?? null,
    refetch: async () => {
      await refetch();
    },
  };
};
