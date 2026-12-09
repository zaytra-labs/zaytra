import { gql } from "@apollo/client";
import { FILE_FRAGMENT, FILE_UPLOAD_FROM_URL_JOB_FRAGMENT } from "./fragments";

/**
 * GraphQL mutations for media domain.
 */

// ============================================
// User Error Fragment
// ============================================

export const USER_ERROR_FRAGMENT = gql`
  fragment UserErrorFields on GenericUserError {
    code
    field
    message
  }
`;

// ============================================
// File Upload Mutations
// ============================================

/**
 * Upload a file via multipart form data.
 */
export const FILE_UPLOAD_MUTATION = gql`
  mutation FileUpload($input: FileUploadInput!) {
    mediaMutation {
      fileUpload(input: $input) {
        file {
          ...FileFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${FILE_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Create an external media file (YouTube, Vimeo, etc).
 */
export const FILE_CREATE_EXTERNAL_MUTATION = gql`
  mutation FileCreateExternal($input: FileCreateExternalInput!) {
    mediaMutation {
      fileCreateExternal(input: $input) {
        file {
          ...FileFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${FILE_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/**
 * Upload avatar or logo for a user or organization.
 * The file is stored in the entity's asset group.
 */
// ============================================
// File Delete Mutations
// ============================================

/**
 * Delete multiple files (soft delete by default, hard delete optional).
 */
export const FILE_DELETE_MUTATION = gql`
  mutation FileDelete($fileId: ID!, $permanent: Boolean! = false) {
    mediaMutation {
      fileDelete(fileId: $fileId, permanent: $permanent) {
        deletedFileId
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${USER_ERROR_FRAGMENT}
`;

/** Restore multiple soft-deleted files. */
export const FILE_RESTORE_MUTATION = gql`
  mutation FileRestore($fileId: ID!) {
    mediaMutation {
      fileUpdate(fileId: $fileId, operations: { lifecycle: { action: RESTORE } }) {
        file {
          ...FileFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${FILE_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

/** Clear a deletion error so the file can be retried or restored. */
export const FILE_CLEAR_ERROR_MUTATION = gql`
  mutation FileClearError($fileId: ID!) {
    mediaMutation {
      fileUpdate(fileId: $fileId, operations: { lifecycle: { action: CLEAR_ERROR } }) {
        file {
          ...FileFields
        }
        userErrors {
          ...UserErrorFields
        }
      }
    }
  }
  ${FILE_FRAGMENT}
  ${USER_ERROR_FRAGMENT}
`;

export const FILE_UPLOAD_FROM_URL_MUTATION = gql`
  mutation FileUploadFromUrl($input: FileUploadFromUrlInput!) {
    mediaMutation {
      fileUploadFromUrl(input: $input) {
        job {
          ...FileUploadFromUrlJobFields
        }
        userErrors {
          code
          field
          message
        }
      }
    }
  }
  ${FILE_UPLOAD_FROM_URL_JOB_FRAGMENT}
`;
