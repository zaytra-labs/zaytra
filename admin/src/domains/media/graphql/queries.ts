import { gql } from "@apollo/client";
import {
  FILE_BASIC_FRAGMENT,
  FILE_FRAGMENT,
  FILE_UPLOAD_FROM_URL_JOB_FRAGMENT,
  PAGE_INFO_FRAGMENT,
} from "./fragments";

/**
 * GraphQL queries for media domain.
 */

// ============================================
// File Queries
// ============================================

/**
 * Get paginated list of files with filtering and sorting.
 */
export const FILES_QUERY = gql`
  query Files(
    $first: Int
    $after: String
    $last: Int
    $before: String
    $where: FileWhereInput
    $orderBy: [FileOrderByInput!]
    $state: FileStateScope
  ) {
    files(
      first: $first
      after: $after
      last: $last
      before: $before
      where: $where
      orderBy: $orderBy
      state: $state
    ) {
      edges {
        node {
          ...FileBasicFields
        }
        cursor
      }
      pageInfo {
        ...PageInfoFields
      }
      totalCount
    }
  }
  ${FILE_BASIC_FRAGMENT}
  ${PAGE_INFO_FRAGMENT}
`;

/**
 * Get a single file by ID.
 */
export const FILE_QUERY = gql`
  query File($id: ID!) {
    file(id: $id) {
      ...FileFields
    }
  }
  ${FILE_FRAGMENT}
`;

export const FILE_UPLOAD_FROM_URL_JOB_QUERY = gql`
  query FileUploadFromUrlJob($id: ID!) {
    fileUploadFromUrlJob(id: $id) {
      ...FileUploadFromUrlJobFields
    }
  }
  ${FILE_UPLOAD_FROM_URL_JOB_FRAGMENT}
`;
