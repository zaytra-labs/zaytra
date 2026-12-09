"use client";
import { useQuery } from "@apollo/client/react";
import { APPLICATIONS_QUERY } from "../graphql/queries";
import type { ApplicationsData } from "../graphql/operation-types";

export function useApplications() {
  const query = useQuery<ApplicationsData, { after?: string }>(APPLICATIONS_QUERY, {
    fetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: true,
  });
  const connection = query.data?.workflowControlQuery.applications;
  return {
    items: connection?.edges.map(({ node }) => node) ?? [],
    loading: query.loading,
    error: query.error,
    refetch: query.refetch,
    hasMore: connection?.pageInfo.hasNextPage ?? false,
    loadMore: () =>
      query.fetchMore({
        variables: { after: connection?.pageInfo.endCursor ?? undefined },
        updateQuery: (previous, { fetchMoreResult }) => ({
          workflowControlQuery: {
            applications: {
              ...fetchMoreResult.workflowControlQuery.applications,
              edges: [
                ...previous.workflowControlQuery.applications.edges,
                ...fetchMoreResult.workflowControlQuery.applications.edges,
              ],
            },
          },
        }),
      }),
  };
}
