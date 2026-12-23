"use client";

import { useMutation } from "@apollo/client/react";
import { ConfirmError } from "zaytra/admin";
import { useCommandKeys, useDeletionKey } from "@/hooks/use-command-keys";
import { useOpsFailure } from "../../shared/components/ops-error";
import { useOperatorSession } from "../../shared/session/operator-session";
import {
  ORGANIZATION_PROJECTS_QUERY,
  ORGANIZATION_STATE_QUERY,
  REQUEST_DELETION_MUTATION,
  RESTORE_TENANT_MUTATION,
  type RequestDeletionMutationData,
  type RequestDeletionMutationVariables,
  type RestoreTenantMutationData,
  type RestoreTenantMutationVariables,
} from "../graphql";
import { ORGANIZATION_STATES_QUERY } from "../../organizations/graphql";

const refetchQueries = [
  ORGANIZATION_STATE_QUERY,
  ORGANIZATION_STATES_QUERY,
  ORGANIZATION_PROJECTS_QUERY,
];

/**
 * Deletion keeps its key in this tab for the operator, so a lost response is never sent again as a
 * new request. Restoring names the deletion request it cancels.
 */
export function useTenantDeletion() {
  const { operator } = useOperatorSession();
  const deletionKey = useDeletionKey(operator?.userId);
  const keyFor = useCommandKeys();
  const failure = useOpsFailure();
  const [request] = useMutation<RequestDeletionMutationData, RequestDeletionMutationVariables>(
    REQUEST_DELETION_MUTATION,
    { refetchQueries, awaitRefetchQueries: true },
  );
  const [restore] = useMutation<RestoreTenantMutationData, RestoreTenantMutationVariables>(
    RESTORE_TENANT_MUTATION,
    { refetchQueries, awaitRefetchQueries: true },
  );
  return {
    async requestDeletion(organizationId: string, handle: string) {
      const { commandKey, settle } = deletionKey(["ops", organizationId, handle]);
      const result = await request({ variables: { organizationId, handle, commandKey } }).catch(
        (error: unknown) => {
          throw failure(error);
        },
      );
      // IAM keeps the outcome of the key, a refusal included: a new attempt needs a new key.
      settle();
      if (result.data?.requestDeletion.error) {
        throw new ConfirmError(result.data.requestDeletion.error);
      }
    },
    async restoreTenant(organizationId: string, requestId: string) {
      const key = keyFor({ restore: organizationId, requestId });
      const result = await restore({
        variables: { organizationId, requestId, commandKey: key.commandKey },
      }).catch((error: unknown) => {
        throw failure(error);
      });
      key.settle();
      if (result.data?.restoreTenant.error) {
        throw new ConfirmError(result.data.restoreTenant.error);
      }
    },
  };
}
