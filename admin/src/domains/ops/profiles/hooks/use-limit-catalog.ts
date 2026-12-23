"use client";

import { useQuery } from "@apollo/client/react";
import { LIMIT_CATALOG_QUERY, type LimitCatalogQueryData } from "../graphql";

/** Limits that services declare. Instance limits are edited in settings, not in profiles. */
export function useLimitCatalog({ skip = false }: { skip?: boolean } = {}) {
  const { data, loading, error, refetch } = useQuery<LimitCatalogQueryData>(LIMIT_CATALOG_QUERY, {
    skip,
  });
  const catalog = data?.entitlementState.catalog ?? [];
  return {
    catalog,
    tenantLimits: catalog.filter((limit) => limit.scope !== "instance"),
    loading: loading && !data,
    error: error ?? null,
    refetch,
  };
}
