"use client";

import { useMutation } from "@apollo/client/react";
import { useCallback } from "react";
import { FILE_DELETE_MUTATION } from "../graphql";
import type { ApiFileDeletePayload, ApiGenericUserError } from "@/graphql/types";

interface DeleteFilesResult {
  acceptedIds: string[];
  /** Files the server refused or whose request did not reach it. */
  failedIds: string[];
  startedHardDeleteIds: string[];
  userErrors: ApiGenericUserError[];
}

interface UseDeleteFilesReturn {
  deleteFiles: (ids: string[], permanent?: boolean) => Promise<DeleteFilesResult>;
  loading: boolean;
  error: Error | null;
}

interface FileDeleteManyResponse {
  fileDelete: ApiFileDeletePayload;
}

/**
 * Hook for deleting multiple files, one request per file. A failed request does not hide the result
 * of the others; it throws only when no request reached the server.
 * By default performs soft delete. Pass hardDelete=true for permanent deletion.
 */
export function useDeleteFiles(): UseDeleteFilesReturn {
  const [mutate, { loading, error }] = useMutation<
    FileDeleteManyResponse,
    { fileId: string; permanent?: boolean }
  >(FILE_DELETE_MUTATION);

  const deleteFiles = useCallback(
    async (ids: string[], permanent = false): Promise<DeleteFilesResult> => {
      const results = await Promise.allSettled(
        ids.map((fileId) => mutate({ variables: { fileId, permanent } })),
      );
      const failure = results.find((result) => result.status === "rejected");
      if (failure && results.every((result) => result.status === "rejected")) {
        throw failure.reason;
      }
      const payloads = results.flatMap((result) =>
        result.status === "fulfilled" && result.value.data?.fileDelete
          ? [result.value.data.fileDelete]
          : [],
      );
      const acceptedIds = payloads.flatMap((payload) =>
        payload.deletedFileId ? [payload.deletedFileId] : [],
      );

      return {
        acceptedIds,
        failedIds: ids.filter((id) => !acceptedIds.includes(id)),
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
