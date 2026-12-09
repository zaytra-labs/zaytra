"use client";

import { AuditAction } from "@/graphql/types";
import { useAuditTimeline } from "./use-audit-timeline";

export function useLatestAuditEntry(entityId: string | null | undefined) {
  const query = useAuditTimeline({
    entityId: null,
    pageSize: 1,
    where: entityId
      ? {
          aggregateId: entityId,
          actions: [AuditAction.Update, AuditAction.Create],
        }
      : null,
    skip: !entityId,
  });

  return {
    ...query,
    entry: query.entries[0] ?? null,
  };
}
