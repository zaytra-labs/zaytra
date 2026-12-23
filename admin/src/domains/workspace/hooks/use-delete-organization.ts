"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { useCurrentUser } from "@/domains/auth";
import { useDeletionKey } from "@/hooks/use-command-keys";
import type { ApiOrganizationDeletePayload } from "@/graphql/types";
import { DELETE_ORGANIZATION_MUTATION } from "../graphql";

export function useDeleteOrganization() {
  const { user } = useCurrentUser();
  const keyFor = useDeletionKey(user?.id);
  const [mutate, { loading, error }] = useMutation<
    { organizationDelete: ApiOrganizationDeletePayload },
    { organizationId: string; handle: string; commandKey: string }
  >(DELETE_ORGANIZATION_MUTATION);

  const deleteOrganization = useCallback(
    async (organizationId: string, handle: string) => {
      const { commandKey, settle } = keyFor([organizationId, handle]);
      const variables = { organizationId, handle, commandKey };
      const send = (withoutSelection: boolean) =>
        mutate({
          variables,
          context: { withoutSelection },
          update(cache, result) {
            if (result.data?.organizationDelete.organizationId) {
              cache.evict({
                id: cache.identify({ __typename: "Organization", id: organizationId }),
              });
              cache.gc();
            }
          },
        });
      const response = await send(false).catch(async (error: unknown) => {
        // The account route can only read this caller's original receipt.
        const replay = await send(true).catch(() => undefined);
        if (!replay?.data?.organizationDelete.organizationId) {
          throw error;
        }
        return replay;
      });
      const payload = response.data?.organizationDelete;
      if (!payload) {
        throw new Error("Missing deletion receipt");
      }
      settle();
      return payload;
    },
    [keyFor, mutate],
  );

  return { deleteOrganization, loading, error: error ?? null };
}
