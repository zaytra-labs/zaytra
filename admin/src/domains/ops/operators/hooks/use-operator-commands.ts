"use client";

import { useMutation } from "@apollo/client/react";
import { useIntl } from "react-intl";
import { ConfirmError } from "zaytra/admin";
import { useOpsFailure } from "../../shared/components/ops-error";
import {
  CANCEL_OPERATOR_INVITATION_MUTATION,
  INVITE_OPERATOR_MUTATION,
  OPERATORS_QUERY,
  REVOKE_OPERATOR_MUTATION,
  SET_PLATFORM_USER_BLOCKED_MUTATION,
  type CancelOperatorInvitationMutationData,
  type CancelOperatorInvitationMutationVariables,
  type InviteOperatorMutationData,
  type InviteOperatorMutationVariables,
  type RevokeOperatorMutationData,
  type RevokeOperatorMutationVariables,
  type SetPlatformUserBlockedMutationData,
  type SetPlatformUserBlockedMutationVariables,
} from "../graphql";

const refetchQueries = [OPERATORS_QUERY];

/** IAM operator commands are idempotent by their arguments and take no command key. */
const messages = {
  unchanged: {
    id: "admin.ops.operators.unchanged",
    defaultMessage: "IAM did not apply the change. Reload the list and try again.",
  },
};

export function useOperatorCommands() {
  const intl = useIntl();
  const failure = useOpsFailure();
  /** IAM answers `false` when it applied nothing; that is not a success. */
  const applied = (value: boolean | undefined) => {
    if (value !== true) {
      throw new ConfirmError(intl.formatMessage(messages.unchanged));
    }
  };
  const rethrow = (error: unknown): never => {
    throw failure(error);
  };
  const [invite] = useMutation<InviteOperatorMutationData, InviteOperatorMutationVariables>(
    INVITE_OPERATOR_MUTATION,
    { refetchQueries, awaitRefetchQueries: true },
  );
  const [cancel, cancelState] = useMutation<
    CancelOperatorInvitationMutationData,
    CancelOperatorInvitationMutationVariables
  >(CANCEL_OPERATOR_INVITATION_MUTATION, { refetchQueries, awaitRefetchQueries: true });
  const [revoke] = useMutation<RevokeOperatorMutationData, RevokeOperatorMutationVariables>(
    REVOKE_OPERATOR_MUTATION,
    { refetchQueries, awaitRefetchQueries: true },
  );
  const [setBlocked, blockState] = useMutation<
    SetPlatformUserBlockedMutationData,
    SetPlatformUserBlockedMutationVariables
  >(SET_PLATFORM_USER_BLOCKED_MUTATION);
  return {
    cancelling: cancelState.loading,
    blocking: blockState.loading,
    async inviteOperator(variables: InviteOperatorMutationVariables) {
      applied((await invite({ variables }).catch(rethrow)).data?.inviteOperator);
    },
    async cancelInvitation(userId: string) {
      applied(
        (await cancel({ variables: { userId } }).catch(rethrow)).data?.cancelOperatorInvitation,
      );
    },
    async revokeOperator(userId: string) {
      applied((await revoke({ variables: { userId } }).catch(rethrow)).data?.revokeOperator);
    },
    async setUserBlocked(userId: string, blocked: boolean) {
      applied(
        (await setBlocked({ variables: { userId, blocked } }).catch(rethrow)).data
          ?.setPlatformUserBlocked,
      );
    },
  };
}
