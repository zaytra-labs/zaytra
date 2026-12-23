"use client";

import { NetworkStatus } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import {
  PROJECT_STATES_QUERY,
  type ProjectStatesQueryData,
  type ProjectStatesQueryVariables,
} from "../graphql";

const PAGE_SIZE = 50;

/** Lifecycle states of every project, a page at a time. */
export function useProjectStates() {
  const { data, loading, error, refetch, fetchMore, networkStatus } = useQuery<
    ProjectStatesQueryData,
    ProjectStatesQueryVariables
  >(PROJECT_STATES_QUERY, { variables: { limit: PAGE_SIZE }, notifyOnNetworkStatusChange: true });
  const nextCursor = data?.projectStates.nextCursor ?? null;
  return {
    items: data?.projectStates.items ?? [],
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
            variables: { cursor: nextCursor, limit: PAGE_SIZE },
            updateQuery: (previous, { fetchMoreResult }) => ({
              projectStates: {
                ...fetchMoreResult.projectStates,
                items: [...previous.projectStates.items, ...fetchMoreResult.projectStates.items],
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
