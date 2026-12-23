"use client";

import { NetworkStatus } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import { RUNS_QUERY, type RunsQueryData, type RunsQueryVariables } from "../graphql";

const PAGE_SIZE = 50;

export interface RunFilters {
  id?: string;
  operation?: string;
  status?: string;
}

/** Retained durable runs across services and Apps, newest first. */
export function useRuns(filters: RunFilters) {
  const { data, loading, error, refetch, fetchMore, networkStatus } = useQuery<
    RunsQueryData,
    RunsQueryVariables
  >(RUNS_QUERY, { variables: { ...filters, limit: PAGE_SIZE }, notifyOnNetworkStatusChange: true });
  const nextCursor = data?.runs.nextCursor ?? null;
  return {
    runs: data?.runs.items ?? [],
    nextCursor,
    loading,
    initialLoading: loading && !data,
    error: error ?? null,
    refetch,
    /** A page is being added; a second request would duplicate it. */
    loadingMore: networkStatus === NetworkStatus.fetchMore,
    loadMore: () =>
      nextCursor && networkStatus !== NetworkStatus.fetchMore
        ? fetchMore({
            variables: { cursor: nextCursor },
            updateQuery: (previous, { fetchMoreResult }) => ({
              runs: {
                ...fetchMoreResult.runs,
                items: [...previous.runs.items, ...fetchMoreResult.runs.items],
              },
            }),
          }).then(
            () => undefined,
            // The list stays as it was; the error state shows on the next read.
            () => undefined,
          )
        : Promise.resolve(),
  };
}
