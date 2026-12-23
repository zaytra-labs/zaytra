"use client";

import { useQuery } from "@apollo/client/react";
import { ORGANIZATION_BASIC_QUERY, ORGANIZATION_QUERY } from "../graphql";
import type { ApiOrganization } from "@/graphql/types";

interface UseOrganizationOptions {
  skip?: boolean;
}

interface UseOrganizationReturn {
  organization: ApiOrganization | null;
  loading: boolean;
  error: Error | null;
  refetch: () => void;
}

/**
 * Hook for fetching a single organization with full membership details.
 * Includes roles and resources. The roster is queried separately.
 *
 * @param name - The organization name (URL-friendly identifier) to fetch
 * @param options - Optional configuration
 */
export function useOrganization(
  name: string,
  options: UseOrganizationOptions = {},
): UseOrganizationReturn {
  const { skip = false } = options;

  // A direct workspace link has no cached ID. Resolve it without selecting
  // membership first, so that the gateway can scope the second request.
  const lookup = useQuery<{ organization: Pick<ApiOrganization, "id" | "name"> | null }>(
    ORGANIZATION_BASIC_QUERY,
    {
      variables: { name },
      context: { withoutSelection: true },
      skip: skip || !name,
      fetchPolicy: "cache-first",
    },
  );
  const selected =
    !skip && !!name && lookup.data?.organization?.name === name && !!lookup.data.organization.id;
  const details = useQuery<{ organization: ApiOrganization | null }>(ORGANIZATION_QUERY, {
    variables: { name },
    skip: !selected,
    fetchPolicy: "cache-and-network",
  });
  const organization = details.data?.organization;
  return {
    organization: selected && organization?.name === name ? organization : null,
    loading: lookup.loading || (selected && details.loading),
    error: lookup.error ?? details.error ?? null,
    refetch: () => void (selected ? details.refetch() : lookup.refetch()),
  };
}
