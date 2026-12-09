"use client";

import { useCallback } from "react";
import { useMutation } from "@apollo/client/react";
import { FILE_RESTORE_MUTATION } from "../graphql";
import type { ApiFileUpdatePayload, ApiGenericUserError } from "@/graphql/types";

interface RestoreFilesResult {
  restoredIds: string[];
  userErrors: ApiGenericUserError[];
}

interface FileRestoreManyResponse {
  mediaMutation: {
    fileUpdate: ApiFileUpdatePayload;
  };
}

export function useRestoreFiles() {
  const [mutate, { loading, error }] = useMutation<FileRestoreManyResponse, { fileId: string }>(
    FILE_RESTORE_MUTATION,
  );

  const restoreFiles = useCallback(
    async (ids: string[]): Promise<RestoreFilesResult> => {
      const results = await Promise.all(ids.map((fileId) => mutate({ variables: { fileId } })));
      const payloads = results.flatMap((result) =>
        result.data?.mediaMutation.fileUpdate ? [result.data.mediaMutation.fileUpdate] : [],
      );

      return {
        restoredIds: payloads.flatMap((payload) => (payload.file ? [payload.file.id] : [])),
        userErrors: payloads.flatMap((payload) => payload.userErrors),
      };
    },
    [mutate],
  );

  return { restoreFiles, loading, error: error ?? null };
}
