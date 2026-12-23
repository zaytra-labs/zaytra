"use client";

import { useMutation } from "@apollo/client/react";
import { ConfirmError } from "zaytra/admin";
import { useCommandKeys } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  CLEAR_HOLD_MUTATION,
  ORGANIZATION_PROJECTS_QUERY,
  ORGANIZATION_STATE_QUERY,
  SET_HOLD_MUTATION,
  type ClearHoldMutationData,
  type ClearHoldMutationVariables,
  type SetHoldMutationData,
  type SetHoldMutationVariables,
} from "../graphql";
import { ORGANIZATION_STATES_QUERY } from "../../organizations/graphql";
import { PROJECT_STATES_QUERY } from "../../projects/graphql";

export interface TenantHoldInput {
  organizationId: string;
  projectId?: string | null;
  reason: string;
  clear: boolean;
}

/** Sets or clears the operator hold of an organization or one project. */
export function useTenantHold() {
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const options = {
    refetchQueries: [
      ORGANIZATION_STATE_QUERY,
      ORGANIZATION_STATES_QUERY,
      ORGANIZATION_PROJECTS_QUERY,
      PROJECT_STATES_QUERY,
    ],
    awaitRefetchQueries: true,
  };
  const [setHold, setState] = useMutation<SetHoldMutationData, SetHoldMutationVariables>(
    SET_HOLD_MUTATION,
    options,
  );
  const [clearHold, clearState] = useMutation<ClearHoldMutationData, ClearHoldMutationVariables>(
    CLEAR_HOLD_MUTATION,
    options,
  );
  return {
    loading: setState.loading || clearState.loading,
    async changeHold({ organizationId, projectId, reason, clear }: TenantHoldInput) {
      const key = keyFor({ hold: clear ? "clear" : "set", organizationId, projectId, reason });
      const variables = {
        organizationId,
        projectId: projectId ?? null,
        reason,
        commandKey: key.commandKey,
      };
      const change = await (
        clear
          ? clearHold({ variables }).then((result) => result.data?.clearHold)
          : setHold({ variables }).then((result) => result.data?.setHold)
      ).catch((error: unknown) => {
        throw failure(error);
      });
      // IAM keeps the outcome of the key, a refusal included: a new attempt needs a new key.
      key.settle();
      if (change?.error) {
        throw new ConfirmError(change.error);
      }
    },
  };
}
