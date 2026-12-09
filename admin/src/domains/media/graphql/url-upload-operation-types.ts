import type {
  ApiFileUploadFromUrlInput,
  ApiFileUploadFromUrlJob,
  ApiFileUploadFromUrlPayload,
} from "@/graphql/types";
export interface UploadFromUrlData {
  mediaMutation: { fileUploadFromUrl: ApiFileUploadFromUrlPayload };
}
export interface UploadFromUrlVariables {
  input: ApiFileUploadFromUrlInput;
}
export interface UploadFromUrlActivityData {
  fileUploadFromUrlJobActivity: ApiFileUploadFromUrlJob | null;
}
