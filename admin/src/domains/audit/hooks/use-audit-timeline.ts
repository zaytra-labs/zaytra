"use client";

import { NetworkStatus } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import type { ApiAuditEntryWhereInput } from "@/graphql/types";
import {
  AUDIT_ENTRIES_QUERY,
  AUDIT_TIMELINE_QUERY,
  type AuditTimelineConnection,
  type AuditTimelineQueryData,
  type AuditTimelineQueryVariables,
} from "../graphql";

interface UseAuditTimelineOptions {
  entityId?: string | null;
  pageSize: number;
  where?: ApiAuditEntryWhereInput | null;
  skip?: boolean;
}

function getConnection(
  data: AuditTimelineQueryData | undefined,
  entityId: string | null,
): AuditTimelineConnection | null {
  if (!data) {
    return null;
  }
  return (entityId ? data.auditQuery.activityLog : data.auditQuery.auditEntries) ?? null;
}

export function useAuditTimeline({
  entityId = null,
  pageSize,
  where,
  skip = false,
}: UseAuditTimelineOptions) {
  const query = entityId ? AUDIT_TIMELINE_QUERY : AUDIT_ENTRIES_QUERY;
  const result = useQuery<AuditTimelineQueryData, AuditTimelineQueryVariables>(query, {
    variables: {
      first: pageSize,
      after: null,
      ...(entityId ? { entityId } : { where: where ?? null }),
    },
    skip,
    fetchPolicy: "cache-and-network",
    notifyOnNetworkStatusChange: true,
  });
  const connection = getConnection(result.data ?? result.previousData, entityId);

  const loadMore = async () => {
    if (!connection?.pageInfo.hasNextPage || !connection.pageInfo.endCursor) {
      return;
    }

    await result.fetchMore({
      variables: {
        first: pageSize,
        after: connection.pageInfo.endCursor,
        ...(entityId ? { entityId } : { where: where ?? null }),
      },
      updateQuery: (previous, { fetchMoreResult }) => {
        const previousConnection = getConnection(previous, entityId);
        const nextConnection = getConnection(fetchMoreResult, entityId);
        if (!previousConnection || !nextConnection) {
          return previous;
        }

        const mergedConnection: AuditTimelineConnection = {
          ...nextConnection,
          edges: [...previousConnection.edges, ...nextConnection.edges],
        };

        return {
          auditQuery: entityId
            ? { ...previous.auditQuery, activityLog: mergedConnection }
            : { ...previous.auditQuery, auditEntries: mergedConnection },
        };
      },
    });
  };

  return {
    entries: connection?.edges.map((edge) => edge.node) ?? [],
    totalCount: connection?.totalCount ?? 0,
    hasMore: connection?.pageInfo.hasNextPage ?? false,
    loading: result.loading && !connection,
    refreshing: result.networkStatus === NetworkStatus.refetch,
    loadingMore: result.networkStatus === NetworkStatus.fetchMore,
    error: result.error ?? null,
    loadMore,
    refetch: result.refetch,
  };
}
