import type { AggregateMutationAuditChange } from "@zaytra/event-contracts";
import type { RunScriptContext } from "../../../kernel/types.js";
export interface FileUploadFromUrlItemInput {
  readonly itemKey: string;
  readonly jobId: string;
  readonly position: number;
  readonly sourceUrl: string;
  readonly context: RunScriptContext;
}
export interface UrlUploadItemStateInput {
  readonly workerId: string;
  readonly jobId: string;
  readonly position: number;
  readonly status: "PROCESSING" | "SUCCEEDED" | "FAILED";
  readonly fileId: string | null;
  readonly errorCode: string | null;
}

export interface UrlUploadIngestResult {
  readonly fileId: string;
  readonly contentHash: string;
  readonly reused: boolean;
}

export interface UrlUploadImageFindInput {
  readonly sourceUrl: string;
}

export interface UrlUploadImageCommitInput {
  readonly sourceUrl: string;
  readonly contentHash: string;
  readonly sizeBytes: number;
  readonly mimeType: string;
  readonly ext: string;
  readonly width?: number;
  readonly height?: number;
  readonly originalName: string;
  readonly attemptId: string;
  readonly objectKey: string;
  readonly etag?: string;
}

export interface UrlUploadImageCommitResult extends UrlUploadIngestResult {
  readonly auditChanges: readonly Readonly<AggregateMutationAuditChange>[];
}
