"use client";

import { useCallback } from "react";
import { gql, type DocumentNode } from "@apollo/client";
import { useMutation } from "@apollo/client/react";
import { useIntl } from "react-intl";
import type {
  ApiFile,
  ApiGenericUserError,
  ApiMutationProfileAvatarUploadArgs,
} from "@/graphql/types";

const PROFILE_AVATAR_UPLOAD_MUTATION = gql`
  mutation ProfileAvatarUpload($input: FileUploadInput!) {
    upload: profileAvatarUpload(input: $input) {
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

const ORGANIZATION_LOGO_UPLOAD_MUTATION = gql`
  mutation OrganizationLogoUpload($input: FileUploadInput!) {
    upload: organizationLogoUpload(input: $input) {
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

type ImageFile = Pick<ApiFile, "id" | "url">;

/**
 * Uploads an image that belongs to the user (avatar) or to the selected organization (logo). For
 * `MediaField`: if the response has no file, throws an `Error` with the text of the first business
 * error.
 */
function useImageUpload(mutation: DocumentNode, altText: string) {
  const intl = useIntl();
  const [mutate, { loading, error }] = useMutation<
    { upload: { file: ImageFile | null; userErrors: ApiGenericUserError[] } },
    ApiMutationProfileAvatarUploadArgs
  >(mutation);

  const upload = useCallback(
    async (file: File): Promise<ImageFile> => {
      const result = await mutate({ variables: { input: { file, altText } } });
      const payload = result.data?.upload;
      if (!payload?.file) {
        throw new Error(
          payload?.userErrors[0]?.message ??
            intl.formatMessage({ id: "admin.core.mediaField.uploadFailed" }),
        );
      }
      return payload.file;
    },
    [altText, intl, mutate],
  );

  return { upload, loading, error: error ?? null };
}

export const useAvatarUpload = () =>
  useImageUpload(PROFILE_AVATAR_UPLOAD_MUTATION, "Profile avatar");

export const useOrganizationLogoUpload = () =>
  useImageUpload(ORGANIZATION_LOGO_UPLOAD_MUTATION, "Organization logo");
