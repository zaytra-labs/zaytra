"use client";
import { useQuery } from "@apollo/client/react";
import { useState } from "react";
import { SUMMARY_QUERY } from "../graphql/queries";
import type { SummaryData } from "../graphql/operation-types";

export function useSummary(id: string, available: boolean) {
  const [range] = useState(() => ({
    from: new Date(Date.now() - 86400000).toISOString(),
    to: new Date().toISOString(),
  }));
  const query = useQuery<SummaryData, { id: string; from: string; to: string }>(SUMMARY_QUERY, {
    variables: { id, ...range },
    skip: !available,
    fetchPolicy: "network-only",
  });
  return {
    summary: query.data?.workflowControlQuery.application,
    loading: query.loading,
    error: query.error,
    refetch: () =>
      query.refetch({
        from: new Date(Date.now() - 86400000).toISOString(),
        to: new Date().toISOString(),
      }),
  };
}
