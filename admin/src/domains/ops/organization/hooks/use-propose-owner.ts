"use client";

import { useMutation } from "@apollo/client/react";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  INITIATE_OWNERSHIP_MUTATION,
  type InitiateOwnershipMutationData,
  type InitiateOwnershipMutationVariables,
} from "../graphql";

/** Ownership moves only when the recipient accepts the proposal. */
export function useProposeOwner() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate] = useMutation<InitiateOwnershipMutationData, InitiateOwnershipMutationVariables>(
    INITIATE_OWNERSHIP_MUTATION,
  );
  return {
    async proposeOwner(organizationId: string, recipientId: string) {
      const key = keyFor({ organizationId, recipientId });
      await mutate({
        variables: { organizationId, recipientId, commandKey: key.commandKey },
      }).catch((error: unknown) => {
        throw failure(error);
      });
      key.settle();
    },
  };
}
