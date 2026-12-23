"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { useCurrentUser } from "@/domains/auth";
import { useDeletionKey } from "@/hooks/use-command-keys";
import type { ApiProjectDeletePayload } from "@/graphql/types";
import { DELETE_PROJECT_MUTATION } from "../graphql";

export function useDeleteProject() {
  const { user } = useCurrentUser();
  const keyFor = useDeletionKey(user?.id);
  const [mutate, { loading, error }] = useMutation<
    { projectDelete: ApiProjectDeletePayload },
    { projectId: string; commandKey: string }
  >(DELETE_PROJECT_MUTATION);

  const deleteProject = useCallback(
    async (projectId: string) => {
      const { commandKey, settle } = keyFor([projectId]);
      const variables = { projectId, commandKey };
      const send = (withoutSelection: boolean) =>
        mutate({
          variables,
          context: { withoutSelection },
          update(cache, result) {
            if (result.data?.projectDelete.projectId) {
              cache.evict({ id: cache.identify({ __typename: "Project", id: projectId }) });
              cache.gc();
            }
          },
        });
      const response = await send(false).catch(async (error: unknown) => {
        // The account route can only read this caller's original receipt.
        const replay = await send(true).catch(() => undefined);
        if (!replay?.data?.projectDelete.projectId) {
          throw error;
        }
        return replay;
      });
      const payload = response.data?.projectDelete;
      if (!payload) {
        throw new Error("Missing deletion receipt");
      }
      settle();
      return payload;
    },
    [keyFor, mutate],
  );

  return { deleteProject, loading, error: error ?? null };
}
