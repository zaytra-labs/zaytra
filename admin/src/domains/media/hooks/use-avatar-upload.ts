"use client";

import { useCallback } from "react";
import { gql } from "@apollo/client";
import { useMutation } from "@apollo/client/react";
import { useIntl } from "react-intl";
import type {
  ApiFile,
  ApiGenericUserError,
  ApiMutationProfileAvatarUploadArgs,
} from "@/graphql/types";

const PROFILE_AVATAR_UPLOAD_MUTATION = gql`
  mutation ProfileAvatarUpload($input: FileUploadInput!) {
    profileAvatarUpload(input: $input) {
      file {
        id
        url
      }
      userErrors {
        code
        field
        message
      }
    }
  }
`;

/**
 * Uploads an avatar / logo image via the profile mutation. For `MediaField`: if the response
 * has no file, throws an `Error` with the text of the first business error.
 */
export function useAvatarUpload() {
  const intl = useIntl();
  const [mutate, { loading, error }] = useMutation<
    {
      profileAvatarUpload: {
        file: Pick<ApiFile, "id" | "url"> | null;
        userErrors: ApiGenericUserError[];
      };
    },
    ApiMutationProfileAvatarUploadArgs
  >(PROFILE_AVATAR_UPLOAD_MUTATION);

  const upload = useCallback(
    async (file: File): Promise<Pick<ApiFile, "id" | "url">> => {
      const result = await mutate({ variables: { input: { file, altText: "Profile avatar" } } });
      const payload = result.data?.profileAvatarUpload;
      if (!payload?.file) {
        throw new Error(
          payload?.userErrors[0]?.message ??
            intl.formatMessage({ id: "admin.core.mediaField.uploadFailed" }),
        );
      }
      return payload.file;
    },
    [intl, mutate],
  );

  return { upload, loading, error: error ?? null };
}
