"use client";
import type { DocumentNode } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import type { ApplicationData } from "../graphql/operation-types";

export function useApplicationQuery(
  query: DocumentNode,
  id: string,
  skip = false,
  pollInterval = 0,
) {
  const result = useQuery<ApplicationData, { id: string }>(query, {
    variables: { id },
    skip,
    fetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: true,
    pollInterval,
  });
  return {
    application: result.data?.workflowControlQuery.application ?? null,
    loading: result.loading,
    error: result.error,
    refetch: result.refetch,
  };
}
