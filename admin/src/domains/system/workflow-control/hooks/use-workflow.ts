"use client";
import { useEffect } from "react";
import { useQuery } from "@apollo/client/react";
import { WORKFLOW_QUERY, STEPS_QUERY } from "../graphql/queries";
import type { WorkflowData } from "../graphql/operation-types";

const LIVE_WORKFLOW_STATUSES = new Set(["PENDING", "ENQUEUED", "DELAYED"]);
const LIVE_REFRESH_INTERVAL = 2500;

export function useWorkflow(id: string) {
  const query = useQuery<WorkflowData, { id: string }>(WORKFLOW_QUERY, {
    variables: { id },
    fetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: true,
  });
  const status = query.data?.workflowControlQuery.workflow?.status;

  useEffect(() => {
    if (!status || !LIVE_WORKFLOW_STATUSES.has(status)) {
      query.stopPolling();
      return;
    }

    query.startPolling(LIVE_REFRESH_INTERVAL);
    return () => query.stopPolling();
  }, [query.startPolling, query.stopPolling, status]);

  return {
    workflow: query.data?.workflowControlQuery.workflow ?? null,
    loading: query.loading,
    refreshing: query.networkStatus === 6,
    error: query.error,
    refetch: query.refetch,
  };
}

export function useWorkflowSteps(id: string, live = false) {
  const query = useQuery<WorkflowData, { id: string; after?: string }>(STEPS_QUERY, {
    variables: { id },
    fetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: true,
  });

  useEffect(() => {
    if (!live) {
      query.stopPolling();
      return;
    }

    query.startPolling(LIVE_REFRESH_INTERVAL);
    return () => query.stopPolling();
  }, [live, query.startPolling, query.stopPolling]);

  const connection = query.data?.workflowControlQuery.workflow?.steps;
  return {
    items: connection?.edges.map(({ node }) => node) ?? [],
    hasMore: connection?.pageInfo.hasNextPage ?? false,
    loading: query.loading,
    error: query.error,
    refetch: query.refetch,
    loadMore: () =>
      query.fetchMore({
        variables: { after: connection?.pageInfo.endCursor ?? undefined },
        updateQuery(previous, { fetchMoreResult }) {
          const prior = previous.workflowControlQuery.workflow;
          const next = fetchMoreResult.workflowControlQuery.workflow;
          if (!prior || !next) {
            return fetchMoreResult;
          }
          return {
            workflowControlQuery: {
              workflow: {
                ...next,
                steps: { ...next.steps, edges: [...prior.steps.edges, ...next.steps.edges] },
              },
            },
          };
        },
      }),
  };
}
