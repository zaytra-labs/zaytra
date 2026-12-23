"use client";

import { useQuery } from "@apollo/client/react";
import { useOrganizationDirectory } from "../../organizations/hooks";
import {
  ORGANIZATION_STATE_QUERY,
  type OrganizationStateQueryData,
  type OrganizationStateQueryVariables,
} from "../graphql";

/** Lifecycle state of one organization; the directory entry gives its display name. */
export function useOrganization(organizationId: string) {
  const state = useQuery<OrganizationStateQueryData, OrganizationStateQueryVariables>(
    ORGANIZATION_STATE_QUERY,
    { variables: { organizationId } },
  );
  const organization =
    state.data?.organizationStates.items.find((item) => item.organizationId === organizationId) ??
    null;
  // Every directory read is audited, so it is asked only once the handle is known.
  const directory = useOrganizationDirectory(organization?.handle ?? "", {
    skip: !organization?.handle,
  });
  const entry = directory.items.find((item) => item.id === organizationId);
  return {
    organization,
    name: entry?.displayName ?? organization?.handle ?? "",
    loading: state.loading && !state.data,
    error: state.error ?? null,
    refetch: state.refetch,
  };
}
