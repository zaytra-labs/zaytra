import type {
  FileCreateExternalParams,
  FileCreateExternalResult,
} from "./FileCreateExternalDto.js";

export interface FileCreateExternalWorkflowInput {
  readonly params: FileCreateExternalParams;
  readonly context: {
    readonly projectId: string;
    readonly organizationId: string;
    readonly userId?: string;
    readonly requestId?: string;
    readonly locale?: string;
  };
}

export type FileCreateExternalWorkflowResult = Omit<FileCreateExternalResult, "created">;
