"use client";

import { NetworkStatus } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import {
  ORGANIZATION_PROJECTS_QUERY,
  type OrganizationProjectsQueryData,
  type OrganizationProjectsQueryVariables,
} from "../graphql";

/** Projects of one organization, a page of 100 at a time. */
export function useOrganizationProjects(organizationId: string) {
  const { data, loading, error, refetch, fetchMore, networkStatus } = useQuery<
    OrganizationProjectsQueryData,
    OrganizationProjectsQueryVariables
  >(ORGANIZATION_PROJECTS_QUERY, {
    variables: { organizationId },
    notifyOnNetworkStatusChange: true,
  });
  const nextCursor = data?.projectStates.nextCursor ?? null;
  const loadingMore = networkStatus === NetworkStatus.fetchMore;
  return {
    items: data?.projectStates.items ?? [],
    nextCursor,
    loading: loading && !data,
    loadingMore,
    error: error ?? null,
    refetch,
    loadMore: () =>
      nextCursor && !loadingMore
        ? fetchMore({
            variables: { organizationId, cursor: nextCursor },
            updateQuery: (previous, { fetchMoreResult }) => ({
              projectStates: {
                ...fetchMoreResult.projectStates,
                items: [...previous.projectStates.items, ...fetchMoreResult.projectStates.items],
              },
            }),
          }).then(
            () => undefined,
            () => undefined,
          )
        : Promise.resolve(),
  };
}
