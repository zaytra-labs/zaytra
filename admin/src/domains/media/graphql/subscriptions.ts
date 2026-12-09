import { gql } from "@apollo/client";
import { FILE_UPLOAD_FROM_URL_JOB_FRAGMENT } from "./fragments";
export const FILE_UPLOAD_FROM_URL_JOB_ACTIVITY_SUBSCRIPTION = gql`
  subscription FileUploadFromUrlJobActivity($id: ID!) {
    fileUploadFromUrlJobActivity(id: $id) {
      ...FileUploadFromUrlJobFields
    }
  }
  ${FILE_UPLOAD_FROM_URL_JOB_FRAGMENT}
`;
