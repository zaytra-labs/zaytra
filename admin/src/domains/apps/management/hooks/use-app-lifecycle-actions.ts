"use client";

import { useCallback } from "react";
import { useMutation } from "@apollo/client/react";
import { AppInstallationLifecycleOperationAction } from "@/graphql/types";
import type { ApiGenericUserError } from "@/graphql/types";
import { APP_RESUME_MUTATION, APP_SUSPEND_MUTATION, APP_UNINSTALL_MUTATION } from "../graphql";
import type {
  AppLifecycleActionMutationData,
  AppLifecycleActionMutationVariables,
  AppLifecycleMutationPayload,
} from "../graphql/operation-types";

type AppLifecycleAction = "resume" | "suspend" | "uninstall";

const unexpectedPayload = (cause: unknown): AppLifecycleMutationPayload => ({
  appInstallation: null,
  operation: null,
  userErrors: [
    {
      code: "UNEXPECTED_ERROR",
      message:
        cause instanceof Error
          ? cause.message
          : "admin.apps.management.appManagementModal.unableToUpdateApp",
    },
  ] as ApiGenericUserError[],
});

export const useAppLifecycleActions = () => {
  const [suspendMutation, suspendState] = useMutation<
    AppLifecycleActionMutationData,
    AppLifecycleActionMutationVariables
  >(APP_SUSPEND_MUTATION);
  const [resumeMutation, resumeState] = useMutation<
    AppLifecycleActionMutationData,
    AppLifecycleActionMutationVariables
  >(APP_RESUME_MUTATION);
  const [uninstallMutation, uninstallState] = useMutation<
    AppLifecycleActionMutationData,
    AppLifecycleActionMutationVariables
  >(APP_UNINSTALL_MUTATION);

  const runAction = useCallback(
    async (action: AppLifecycleAction, installationId: string) => {
      let mutation = uninstallMutation;
      if (action === "suspend") {
        mutation = suspendMutation;
      } else if (action === "resume") {
        mutation = resumeMutation;
      }

      try {
        const variables: AppLifecycleActionMutationVariables = {
          appInstallationId: installationId,
        };
        if (action !== "uninstall") {
          variables.operations = {
            lifecycle: {
              action:
                action === "suspend"
                  ? AppInstallationLifecycleOperationAction.Suspend
                  : AppInstallationLifecycleOperationAction.Resume,
            },
          };
        }
        const result = await mutation({
          variables,

          awaitRefetchQueries: true,
        });
        if (action === "uninstall") {
          const payload = result.data?.appsMutation.appInstallationDelete;
          return payload
            ? {
                appInstallation: null,
                operation: payload.operation,
                userErrors: payload.userErrors,
              }
            : unexpectedPayload(null);
        }

        return result.data?.appsMutation.appInstallationUpdate ?? unexpectedPayload(null);
      } catch (cause) {
        return unexpectedPayload(cause);
      }
    },
    [resumeMutation, suspendMutation, uninstallMutation],
  );

  return {
    runAction,
    loading: suspendState.loading || resumeState.loading || uninstallState.loading,
    error: suspendState.error ?? resumeState.error ?? uninstallState.error ?? null,
    reset: () => {
      suspendState.reset();
      resumeState.reset();
      uninstallState.reset();
    },
  };
};
