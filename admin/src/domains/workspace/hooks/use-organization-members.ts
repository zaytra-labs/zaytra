"use client";
import { useApolloClient } from "@apollo/client/react";
import { useEffect, useState } from "react";
import type { ApiOrganization } from "@/graphql/types";
import { useSession } from "@/domains/auth";
import { ORGANIZATION_MEMBERS_QUERY } from "../graphql";

export function useOrganizationMembers(id?: string) {
  const { user } = useSession();
  const scope = JSON.stringify([user?.id, id]);
  const [page, setPage] = useState<{ scope: string; cursors: string[] }>({ scope, cursors: [] });
  const cursors = scope === page.scope ? page.cursors : [];
  const client = useApolloClient();
  const after = cursors.at(-1) ?? null;
  const [result, setResult] = useState<{
    scope: string;
    after: string | null;
    organization: ApiOrganization | null;
    error?: Error;
  }>();
  const userId = user?.id;
  useEffect(() => {
    if (!id || !userId) {
      setResult(undefined);
      return;
    }
    const query = client.watchQuery<{
      organization: ApiOrganization | null;
    }>({
      query: ORGANIZATION_MEMBERS_QUERY,
      variables: { id, after },
      fetchPolicy: "no-cache",
      context: { queryDeduplication: false },
    });
    const subscription = query.subscribe({
      next({ loading, data, dataState, error }) {
        const organization = dataState === "complete" ? data.organization : null;
        setResult(
          loading
            ? undefined
            : {
                scope,
                after,
                error,
                organization: !error && organization?.id === id ? organization : null,
              },
        );
      },
      error(error: Error) {
        setResult({ scope, after, error, organization: null });
      },
    });
    return () => subscription.unsubscribe();
  }, [client, id, userId, scope, after]);
  const current = result?.scope === scope && result.after === after ? result : undefined;
  const loading = !!userId && !!id && !current;
  const org = current?.organization;
  const byUser = new Map(org?.membership.members.map((m) => [m.user.id, m.role]));
  const members =
    org?.members.edges.map(({ node }) => ({ ...node, role: byUser.get(node.user.id) })) ?? [];
  const viewerIsOwner =
    org?.membership.members.some((member) => member.isOwner && member.user.id === userId) ?? false;
  const info = org?.members.pageInfo;
  const cursor = info?.endCursor;
  return {
    members,
    viewerIsOwner,
    error: current?.error,
    loading,
    totalCount: org?.members.totalCount ?? 0,
    previous: cursors.length ? () => setPage({ scope, cursors: cursors.slice(0, -1) }) : undefined,
    next:
      info?.hasNextPage && cursor
        ? () => setPage({ scope, cursors: [...cursors, cursor] })
        : undefined,
  };
}
