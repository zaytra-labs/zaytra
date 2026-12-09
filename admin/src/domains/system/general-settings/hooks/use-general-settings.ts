"use client";

import { useQuery } from "@apollo/client/react";
import type { ApiProject } from "@/graphql/types";
import { GENERAL_SETTINGS_QUERY } from "../graphql";

export const useGeneralSettings = () => {
  const { data, loading, error, refetch } = useQuery<{
    projectQuery: { currentProject: ApiProject | null };
  }>(GENERAL_SETTINGS_QUERY, {
    fetchPolicy: "cache-and-network",
  });

  return {
    project: data?.projectQuery.currentProject ?? null,
    loading,
    error: error ?? null,
    refetch: async () => {
      await refetch();
    },
  };
};
