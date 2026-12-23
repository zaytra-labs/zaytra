"use client";

import { useQuery } from "@apollo/client/react";
import { ENTITLEMENT_PROFILES_QUERY, type EntitlementProfilesQueryData } from "../graphql";

export function useEntitlementProfiles({ skip = false }: { skip?: boolean } = {}) {
  const { data, loading, error, refetch } = useQuery<EntitlementProfilesQueryData>(
    ENTITLEMENT_PROFILES_QUERY,
    { skip },
  );
  const profiles = data?.entitlementProfiles ?? [];
  return {
    profiles,
    /** Profiles that organizations can be assigned to. */
    published: profiles.filter((profile) => profile.published > 0),
    loading: loading && !data,
    error: error ?? null,
    refetch,
  };
}
