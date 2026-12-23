"use client";
import { gql } from "@apollo/client";
import { useQuery } from "@apollo/client/react";
import type { AuditTimelineEntry } from "../graphql";

const LATEST_AUDIT_ENTRY_QUERY = gql`
  query LatestAuditEntry($id: ID!) {
    auditEntries(first: 1, where: { aggregateId: $id, actions: [UPDATE, CREATE] }) {
      edges {
        node {
          __typename
          id
          action
          occurredAt
          applications {
            appliedAt
          }
          actor {
            type
            user {
              id
              email
              firstName
              lastName
              avatar {
                url
              }
            }
          }
          source {
            service
          }
        }
      }
    }
  }
`;
type Summary = Pick<AuditTimelineEntry, "id" | "action" | "occurredAt"> & {
  __typename: "AuditEntry";
  applications: { appliedAt: string }[];
  actor: Pick<AuditTimelineEntry["actor"], "type" | "user">;
  source: { service: string };
};
export function useLatestAuditEntry(entityId: string | null | undefined) {
  const result = useQuery<{ auditEntries: { edges: Array<{ node: Summary }> } }>(
    LATEST_AUDIT_ENTRY_QUERY,
    {
      variables: { id: entityId },
      skip: !entityId,
      fetchPolicy: "no-cache",
    },
  );
  return { ...result, entry: entityId ? (result.data?.auditEntries.edges[0]?.node ?? null) : null };
}
