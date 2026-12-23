"use client";

import { useQuery } from "@apollo/client/react";
import {
  ORGANIZATION_DIRECTORY_QUERY,
  type OrganizationDirectoryQueryData,
  type OrganizationDirectoryQueryVariables,
} from "../graphql";

/** Directory entries by handle, display name or pasted owner ID; at most 100. */
export function useOrganizationDirectory(
  search: string,
  { skip = false }: { skip?: boolean } = {},
) {
  const { data, loading, error, refetch } = useQuery<
    OrganizationDirectoryQueryData,
    OrganizationDirectoryQueryVariables
  >(ORGANIZATION_DIRECTORY_QUERY, { variables: { search: search.trim() }, skip });
  return {
    items: data?.organizationDirectory ?? [],
    loading: loading && !data,
    error: error ?? null,
    refetch,
  };
}
