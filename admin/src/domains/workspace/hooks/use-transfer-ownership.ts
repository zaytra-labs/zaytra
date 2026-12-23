"use client";
import { useMutation } from "@apollo/client/react";
import { useRef } from "react";
import type { ApiMutationProposeOwnershipArgs, ApiOwnershipProposalPayload } from "@/graphql/types";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { TRANSFER_OWNERSHIP_MUTATION } from "../graphql";

export function useTransferOwnership() {
  const [mutate, { loading, error }] = useMutation<
    { proposeOwnership: ApiOwnershipProposalPayload },
    ApiMutationProposeOwnershipArgs
  >(TRANSFER_OWNERSHIP_MUTATION);
  const keyFor = useCommandKeys();
  const pending = useRef(false);
  return {
    loading,
    error,
    async transferOwnership(organizationId: string, recipientId: string) {
      if (pending.current) {
        return;
      }
      pending.current = true;
      const key = keyFor({ organizationId, recipientId });
      try {
        const result = await mutate({
          variables: { organizationId, recipientId, commandKey: key.commandKey },
        });
        const outcome = result.data?.proposeOwnership;
        if (!outcome || (!outcome.proposalId && !outcome.userErrors.length)) {
          throw Error("Missing proposal result");
        }
        key.settle();
        return outcome;
      } finally {
        pending.current = false;
      }
    },
  };
}
