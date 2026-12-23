"use client";

import { useMutation, useQuery } from "@apollo/client/react";
import type { OpsOperationsOverrideInput } from "@/graphql/ops-types";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  APPLY_ENTITLEMENTS_MUTATION,
  ORGANIZATION_ENTITLEMENTS_QUERY,
  RETRY_SNAPSHOTS_MUTATION,
  type ApplyEntitlementsMutationData,
  type ApplyEntitlementsMutationVariables,
  type OrganizationEntitlementsQueryData,
  type OrganizationEntitlementsQueryVariables,
  type RetrySnapshotsMutationData,
} from "../graphql";

/** Catalog, assignment, overrides, scheduled switches and delivery of one organization. */
export function useOrganizationEntitlements(organizationId: string) {
  const { data, loading, error, refetch } = useQuery<
    OrganizationEntitlementsQueryData,
    OrganizationEntitlementsQueryVariables
  >(ORGANIZATION_ENTITLEMENTS_QUERY, { variables: { organizationId } });
  return {
    state: data?.entitlementState ?? null,
    loading: loading && !data,
    error: error ?? null,
    refetch,
  };
}

export interface ApplyEntitlementsInput {
  organizationId: string;
  profileCode: string;
  overrides: OpsOperationsOverrideInput[];
  /** ISO time; immediately when omitted. */
  effectiveAt?: string | null;
  replacePending: boolean;
  reason: string;
}

export function useApplyEntitlements() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate] = useMutation<ApplyEntitlementsMutationData, ApplyEntitlementsMutationVariables>(
    APPLY_ENTITLEMENTS_MUTATION,
    { refetchQueries: [ORGANIZATION_ENTITLEMENTS_QUERY], awaitRefetchQueries: true },
  );
  return {
    async applyEntitlements(input: ApplyEntitlementsInput) {
      const key = keyFor({ apply: input });
      await mutate({ variables: { ...input, commandKey: key.commandKey } }).catch(
        (error: unknown) => {
          throw failure(error);
        },
      );
      key.settle();
    },
  };
}

/** Asks every service to install the limits it has not confirmed. */
export function useRetryDelivery() {
  const failure = useOpsFailure();
  const [mutate, { loading }] = useMutation<RetrySnapshotsMutationData>(RETRY_SNAPSHOTS_MUTATION, {
    refetchQueries: [ORGANIZATION_ENTITLEMENTS_QUERY],
  });
  return {
    loading,
    async retryDelivery() {
      await mutate().catch((error: unknown) => {
        throw failure(error);
      });
    },
  };
}
