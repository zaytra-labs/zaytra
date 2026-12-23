import type { RunScriptContext } from "../../../kernel/types.js";
export interface FileUploadFromUrlInput {
  readonly requestKey: string;
  readonly urls: readonly string[];
  readonly context: RunScriptContext;
}
export interface FileUploadFromUrlResult {
  readonly jobId: string | null;
  readonly userErrors: readonly {
    readonly code: string;
    readonly message: string;
    readonly field: readonly string[];
  }[];
}
export interface FileUploadFromUrlItemStartInput {
  readonly itemKey: string;
  readonly jobId: string;
  readonly position: number;
  readonly sourceUrl: string;
  readonly context: RunScriptContext;
}
export interface UrlUploadJobCreateInput {
  readonly workflowId: string;
  readonly jobId: string;
  readonly urls: readonly string[];
}
export interface UrlUploadAdmissionInput {
  readonly jobId: string;
}
export interface UrlUploadAdmissionResult {
  readonly admitted: boolean;
}
