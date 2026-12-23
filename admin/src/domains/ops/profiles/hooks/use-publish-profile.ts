"use client";

import { useMutation } from "@apollo/client/react";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  ENTITLEMENT_PROFILES_QUERY,
  PUBLISH_PROFILE_MUTATION,
  type PublishProfileMutationData,
  type PublishProfileMutationVariables,
} from "../graphql";

/** Freezes the saved draft as the next version. No organization moves to it. */
export function usePublishProfile() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate, { loading }] = useMutation<
    PublishProfileMutationData,
    PublishProfileMutationVariables
  >(PUBLISH_PROFILE_MUTATION, {
    refetchQueries: [ENTITLEMENT_PROFILES_QUERY],
    awaitRefetchQueries: true,
  });
  return {
    loading,
    async publishProfile(code: string, version: number, terms: readonly unknown[]) {
      // A changed draft is a new command: the same key would repeat the answer to the old draft.
      const key = keyFor({ publish: code, version, terms });
      await mutate({ variables: { code, commandKey: key.commandKey } }).catch((error) => {
        throw failure(error);
      });
      key.settle();
    },
  };
}
