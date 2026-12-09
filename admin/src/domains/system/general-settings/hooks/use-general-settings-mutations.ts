"use client";

import { useMutation } from "@apollo/client/react";
import type {
  ApiGenericUserError,
  ApiProject,
  ApiProjectUpdateInput,
  ApiProjectUpdateOperationResult,
} from "@/graphql/types";
import { useCallback } from "react";
import { UPDATE_GENERAL_SETTINGS_MUTATION } from "../graphql";

export const useUpdateGeneralSettings = () => {
  const [mutate, { loading, error, reset }] = useMutation<
    {
      projectMutation: {
        projectUpdate: {
          project: ApiProject | null;
          operationResults: ApiProjectUpdateOperationResult[];
          userErrors: ApiGenericUserError[];
        };
      };
    },
    {
      projectId: string;
      operations: ApiProjectUpdateInput;
    }
  >(UPDATE_GENERAL_SETTINGS_MUTATION);

  const updateProject = useCallback(
    async (input: {
      projectId: string;

      operations: ApiProjectUpdateInput;
    }) => {
      const result = await mutate({
        variables: input,
      });
      const payload = result.data?.projectMutation.projectUpdate;

      return {
        data: payload?.project ?? null,
        operationResults: payload?.operationResults ?? [],
        userErrors: payload?.userErrors ?? [],
      };
    },
    [mutate],
  );

  return { updateProject, loading, error: error ?? null, reset };
};
