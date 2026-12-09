"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { TRANSFER_OWNERSHIP_MUTATION } from "../graphql";
import type { ApiOrganizationUpdatePayload, ApiGenericUserError } from "@/graphql/types";

interface TransferOwnershipResult {
  success: boolean;
  userErrors: ApiGenericUserError[];
}

interface UseTransferOwnershipReturn {
  transferOwnership: (
    organizationId: string,
    newOwnerId: string,
  ) => Promise<TransferOwnershipResult>;
  loading: boolean;
  error: Error | null;
}

/**
 * Hook for transferring organization ownership to another admin.
 * Only the current owner can transfer ownership.
 * The new owner must already have admin role in the organization.
 */
export function useTransferOwnership(): UseTransferOwnershipReturn {
  const [mutate, { loading, error }] = useMutation<
    { organizationMutation: { organizationUpdate: ApiOrganizationUpdatePayload } },
    { organizationId: string; input: { newOwnerId: string } }
  >(TRANSFER_OWNERSHIP_MUTATION);

  const transferOwnership = useCallback(
    async (organizationId: string, newOwnerId: string): Promise<TransferOwnershipResult> => {
      const result = await mutate({
        variables: { organizationId, input: { newOwnerId } },
      });
      const payload = result.data?.organizationMutation.organizationUpdate;
      const operation = payload?.operationResults[0];

      return {
        success: operation?.applied ?? false,
        userErrors: [...(payload?.userErrors ?? []), ...(operation?.errors ?? [])],
      };
    },
    [mutate],
  );

  return {
    transferOwnership,
    loading,
    error: error ?? null,
  };
}
