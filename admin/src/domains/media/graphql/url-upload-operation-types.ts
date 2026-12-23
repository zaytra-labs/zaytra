import type {
  ApiFileUploadFromUrlInput,
  ApiFileUploadFromUrlJob,
  ApiFileUploadFromUrlPayload,
} from "@/graphql/types";
export interface UploadFromUrlData {
  fileUploadFromUrl: ApiFileUploadFromUrlPayload;
}
export interface UploadFromUrlVariables {
  input: ApiFileUploadFromUrlInput;
}
export interface UploadFromUrlJobData {
  fileUploadFromUrlJob: ApiFileUploadFromUrlJob | null;
}
