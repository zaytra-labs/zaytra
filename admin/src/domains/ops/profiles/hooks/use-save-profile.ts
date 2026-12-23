"use client";

import { useMutation } from "@apollo/client/react";
import type { OpsOperationsTermInput } from "@/graphql/ops-types";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  ENTITLEMENT_PROFILES_QUERY,
  SAVE_PROFILE_MUTATION,
  type SaveProfileMutationData,
  type SaveProfileMutationVariables,
} from "../graphql";

/** Saves the draft terms of a profile; a new code creates the profile. */
export function useSaveProfile() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [mutate, { loading }] = useMutation<SaveProfileMutationData, SaveProfileMutationVariables>(
    SAVE_PROFILE_MUTATION,
    { refetchQueries: [ENTITLEMENT_PROFILES_QUERY], awaitRefetchQueries: true },
  );
  return {
    loading,
    async saveProfile(code: string, terms: OpsOperationsTermInput[]) {
      const key = keyFor({ save: code, terms });
      await mutate({ variables: { code, terms, commandKey: key.commandKey } }).catch((error) => {
        throw failure(error);
      });
      key.settle();
    },
  };
}
