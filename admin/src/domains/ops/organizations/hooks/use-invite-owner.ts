"use client";

import { useMutation } from "@apollo/client/react";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  INVITE_OWNER_MUTATION,
  ORGANIZATION_DIRECTORY_QUERY,
  type InviteOwnerMutationData,
  type InviteOwnerMutationVariables,
} from "../graphql";

export interface InviteOwnerInput {
  email: string;
  handle: string;
  displayName: string;
  profileCode: string;
}

export function useInviteOwner() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate, { loading }] = useMutation<InviteOwnerMutationData, InviteOwnerMutationVariables>(
    INVITE_OWNER_MUTATION,
    { refetchQueries: [ORGANIZATION_DIRECTORY_QUERY] },
  );
  return {
    loading,
    async inviteOwner(input: InviteOwnerInput) {
      const key = keyFor({ invite: input });
      await mutate({ variables: { ...input, commandKey: key.commandKey } }).catch((error) => {
        throw failure(error);
      });
      key.settle();
    },
  };
}
