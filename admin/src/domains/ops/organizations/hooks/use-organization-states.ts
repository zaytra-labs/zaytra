"use client";

import { NetworkStatus } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import {
  ORGANIZATION_STATES_QUERY,
  type OrganizationStatesQueryData,
  type OrganizationStatesQueryVariables,
} from "../graphql";

const PAGE_SIZE = 50;

/** Lifecycle states of every organization, a page at a time. */
export function useOrganizationStates() {
  const { data, loading, error, refetch, fetchMore, networkStatus } = useQuery<
    OrganizationStatesQueryData,
    OrganizationStatesQueryVariables
  >(ORGANIZATION_STATES_QUERY, {
    variables: { limit: PAGE_SIZE },
    notifyOnNetworkStatusChange: true,
  });
  const nextCursor = data?.organizationStates.nextCursor ?? null;
  return {
    items: data?.organizationStates.items ?? [],
    nextCursor,
    loading,
    error: error ?? null,
    refetch,
    /** A page is being added; a second request would duplicate it. */
    loadingMore: networkStatus === NetworkStatus.fetchMore,
    loadMore: () =>
      nextCursor && networkStatus !== NetworkStatus.fetchMore
        ? fetchMore({
            variables: { cursor: nextCursor, limit: PAGE_SIZE },
            updateQuery: (previous, { fetchMoreResult }) => ({
              organizationStates: {
                ...fetchMoreResult.organizationStates,
                items: [
                  ...previous.organizationStates.items,
                  ...fetchMoreResult.organizationStates.items,
                ],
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
