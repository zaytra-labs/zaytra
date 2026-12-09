"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { FILE_DELETE_MUTATION } from "../graphql";
import type { ApiFileDeletePayload, ApiGenericUserError } from "@/graphql/types";

interface DeleteFilesResult {
  acceptedIds: string[];
  startedHardDeleteIds: string[];
  userErrors: ApiGenericUserError[];
}

interface UseDeleteFilesReturn {
  deleteFiles: (ids: string[], permanent?: boolean) => Promise<DeleteFilesResult>;
  loading: boolean;
  error: Error | null;
}

interface FileDeleteManyResponse {
  mediaMutation: {
    fileDelete: ApiFileDeletePayload;
  };
}

/**
 * Hook for deleting multiple files.
 * By default performs soft delete. Pass hardDelete=true for permanent deletion.
 */
export function useDeleteFiles(): UseDeleteFilesReturn {
  const [mutate, { loading, error }] = useMutation<
    FileDeleteManyResponse,
    { fileId: string; permanent?: boolean }
  >(FILE_DELETE_MUTATION);

  const deleteFiles = useCallback(
    async (ids: string[], permanent = false): Promise<DeleteFilesResult> => {
      const results = await Promise.all(
        ids.map((fileId) => mutate({ variables: { fileId, permanent } })),
      );
      const payloads = results.flatMap((result) =>
        result.data?.mediaMutation.fileDelete ? [result.data.mediaMutation.fileDelete] : [],
      );
      const acceptedIds = payloads.flatMap((payload) =>
        payload.deletedFileId ? [payload.deletedFileId] : [],
      );

      return {
        acceptedIds,
        startedHardDeleteIds: permanent ? acceptedIds : [],
        userErrors: payloads.flatMap((payload) => payload.userErrors),
      };
    },
    [mutate],
  );

  return {
    deleteFiles,
    loading,
    error: error ?? null,
  };
}
