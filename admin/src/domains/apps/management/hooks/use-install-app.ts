"use client";

import { useCallback } from "react";
import { useMutation } from "@apollo/client/react";
import type { ApiAppInstallationCreateInput, ApiGenericUserError } from "@/graphql/types";
import { APP_INSTALL_MUTATION } from "../graphql";
import type {
  AppInstallMutationData,
  AppInstallMutationVariables,
} from "../graphql/operation-types";

export const useInstallApp = () => {
  const [mutate, { loading, error, reset }] = useMutation<
    AppInstallMutationData,
    AppInstallMutationVariables
  >(APP_INSTALL_MUTATION);

  const installApp = useCallback(
    async (input: ApiAppInstallationCreateInput) => {
      try {
        const result = await mutate({
          variables: { input },

          awaitRefetchQueries: true,
        });
        const payload = result.data?.appsMutation.appInstallationCreate;

        return {
          installation: payload?.appInstallation ?? null,
          operation: payload?.operation ?? null,
          userErrors: payload?.userErrors ?? [],
        };
      } catch (cause) {
        const message =
          cause instanceof Error
            ? cause.message
            : "admin.apps.management.appManagementModal.unableToUpdateApp";

        return {
          installation: null,
          operation: null,
          userErrors: [{ code: "UNEXPECTED_ERROR", message }] as ApiGenericUserError[],
        };
      }
    },
    [mutate],
  );

  return {
    installApp,
    loading,
    error: error ?? null,
    reset,
  };
};
