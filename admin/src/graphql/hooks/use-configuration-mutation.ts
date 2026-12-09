"use client";

import { useMutation } from "@apollo/client/react";
import type { DocumentNode, OperationVariables } from "@apollo/client";
import type { ApiGenericUserError } from "@/graphql/types";
import { useIntl } from "react-intl";

/** Shared transport for configuration editors; a missing payload is never a successful save. */
export function useConfigurationMutation<
  TData,
  TVariables extends OperationVariables,
  TPayload extends {
    userErrors: ApiGenericUserError[];
    operationResults?: Array<{ applied: boolean; errors: ApiGenericUserError[] }>;
  },
>(document: DocumentNode, select: (data: TData) => TPayload) {
  const adminIntl = useIntl();
  const [execute, state] = useMutation<TData, TVariables>(document);
  const mutate = async (variables: TVariables) => {
    try {
      const result = await execute({ variables });
      const noResultMessage = adminIntl.formatMessage({
        id: "admin.core.graphql.useConfigurationMutation.noResult",
      });
      if (!result.data) {
        throw new Error(noResultMessage);
      }
      const data = select(result.data);
      if (!data) {
        throw new Error(noResultMessage);
      }
      const errors = [
        ...data.userErrors,
        ...(data.operationResults ?? []).flatMap((item) =>
          item.errors.length
            ? item.errors
            : item.applied
              ? []
              : [
                  {
                    message: adminIntl.formatMessage({
                      id: "admin.core.graphql.useConfigurationMutation.theOperationWasNotApplied",
                    }),
                  },
                ],
        ),
      ];
      return { data, userErrors: errors, error: null };
    } catch (cause) {
      const error =
        cause instanceof Error
          ? cause
          : new Error(
              adminIntl.formatMessage({
                id: "admin.core.graphql.useConfigurationMutation.unexpected",
              }),
            );
      return { data: null, userErrors: [] as ApiGenericUserError[], error };
    }
  };
  return { mutate, loading: state.loading, error: state.error ?? null, reset: state.reset };
}
