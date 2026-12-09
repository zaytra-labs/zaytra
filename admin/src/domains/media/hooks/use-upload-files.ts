"use client";

import { useCallback, useState } from "react";
import { useMutation } from "@apollo/client/react";
import {
  FileProvider,
  type ApiFile,
  type ApiFileCreateExternalInput,
  type ApiGenericUserError,
} from "@/graphql/types";
import { FILE_CREATE_EXTERNAL_MUTATION, FILE_UPLOAD_MUTATION } from "../graphql";
import { useIntl } from "react-intl";

export interface UploadFileResult {
  file: ApiFile | null;
  userErrors: ApiGenericUserError[];
}

export interface UploadFilesResult {
  files: ApiFile[];
  userErrors: ApiGenericUserError[];
}

export interface CreateExternalInput {
  provider: FileProvider.Youtube | FileProvider.Vimeo;
  externalId: string;
  url: string;
  thumbnailUrl?: string;
  originalName?: string;
}

export function useUploadFiles() {
  const adminIntl = useIntl();
  const [loading, setLoading] = useState(false);
  const [progress, setProgress] = useState(0);
  const [error, setError] = useState<Error | null>(null);
  const [createExternalMutation] = useMutation<
    {
      mediaMutation: {
        fileCreateExternal: { file: ApiFile | null; userErrors: ApiGenericUserError[] };
      };
    },
    { input: ApiFileCreateExternalInput }
  >(FILE_CREATE_EXTERNAL_MUTATION);
  const [uploadFileMutation] = useMutation<
    {
      mediaMutation: {
        fileUpload: { file: ApiFile | null; userErrors: ApiGenericUserError[] };
      };
    },
    { input: { file: File; altText?: string } }
  >(FILE_UPLOAD_MUTATION);

  const uploadFile = useCallback(
    async (file: File, altText?: string): Promise<UploadFileResult> => {
      setLoading(true);
      setError(null);
      setProgress(0);
      try {
        const result = await uploadFileMutation({ variables: { input: { file, altText } } });
        const payload = result.data?.mediaMutation.fileUpload;
        setProgress(100);
        return { file: payload?.file ?? null, userErrors: payload?.userErrors ?? [] };
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error(adminIntl.formatMessage({ id: "admin.media.uploadFailed" }));
        setError(nextError);
        return {
          file: null,
          userErrors: [{ code: "UPLOAD_FAILED", message: nextError.message }],
        };
      } finally {
        setLoading(false);
      }
    },
    [adminIntl, uploadFileMutation],
  );

  const uploadFiles = useCallback(
    async (files: File[]): Promise<UploadFilesResult> => {
      const uploadedFiles: ApiFile[] = [];
      const userErrors: ApiGenericUserError[] = [];
      for (const [index, file] of files.entries()) {
        const result = await uploadFile(file);
        if (result.file) {
          uploadedFiles.push(result.file);
        }
        userErrors.push(...result.userErrors);
        setProgress(Math.round(((index + 1) / files.length) * 100));
      }
      return { files: uploadedFiles, userErrors };
    },
    [uploadFile],
  );

  const createExternal = useCallback(
    async (input: CreateExternalInput): Promise<UploadFileResult> => {
      setLoading(true);
      setError(null);
      setProgress(0);
      try {
        const result = await createExternalMutation({ variables: { input } });
        const payload = result.data?.mediaMutation.fileCreateExternal;
        setProgress(100);
        return { file: payload?.file ?? null, userErrors: payload?.userErrors ?? [] };
      } catch (cause) {
        const nextError =
          cause instanceof Error
            ? cause
            : new Error(adminIntl.formatMessage({ id: "admin.media.createFailed" }));
        setError(nextError);
        return {
          file: null,
          userErrors: [{ code: "CREATE_EXTERNAL_FAILED", message: nextError.message }],
        };
      } finally {
        setLoading(false);
      }
    },
    [adminIntl, createExternalMutation],
  );

  return {
    uploadFile,
    uploadFiles,
    createExternal,
    loading,
    progress,
    error,
  };
}
