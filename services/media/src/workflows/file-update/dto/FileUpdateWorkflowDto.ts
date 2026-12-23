import type { UserError } from "../../../kernel/BaseScript.js";
import type { MediaProcessingStatus, MediaType } from "../../../repositories/FileRepository.js";
import type { MediaSource } from "../../../repositories/models/index.js";

export interface FileWorkflowContext {
  readonly projectId: string;
  readonly organizationId: string;
  readonly userId?: string;
  readonly requestId: string;
  readonly locale: string;
}

export interface FileOperationMeta {
  readonly fieldPrefix: readonly string[];
}

export interface FileFieldsParams {
  readonly altText?: string | null;
  readonly originalName?: string | null;
  readonly meta?: Record<string, unknown> | null;
  readonly mediaType?: MediaType;
  readonly previewFileId?: string | null;
  readonly thumbhash?: string | null;
  readonly processingStatus?: MediaProcessingStatus;
  readonly processingError?: string | null;
}

export type FileUpdateOperation =
  | { readonly type: "fields"; readonly params: FileFieldsParams; readonly meta: FileOperationMeta }
  | {
      readonly type: "lifecycle";
      readonly action: "restore" | "clearError";
      readonly meta: FileOperationMeta;
    }
  | {
      readonly type: "sourceCreate";
      readonly sourceFileId: string;
      readonly values: {
        readonly kind: string;
        readonly format: string;
        readonly sortOrder?: number;
      };
      readonly meta: FileOperationMeta;
    }
  | {
      readonly type: "sourceUpdate";
      readonly sourceFileId: string;
      readonly values: {
        readonly kind?: string;
        readonly format?: string;
        readonly sortOrder?: number;
      };
      readonly meta: FileOperationMeta;
    }
  | {
      readonly type: "sourceDelete";
      readonly sourceFileId: string;
      readonly meta: FileOperationMeta;
    };

export interface FileOperationResult {
  readonly type: "fields" | "lifecycle" | "source";
  readonly applied: boolean;
  readonly entityId?: string;
  readonly source?: MediaSource | null;
  readonly errors: readonly UserError[];
}

export interface FileUpdateChanges {
  changed: boolean;
  changedOperationTypes: string[];
  applications?: import("@zaytra/event-contracts").CommandApplicationFact[];
  auditOperations: Array<{
    readonly position: number;
    readonly type: string;
    readonly action: "CREATE" | "UPDATE" | "DELETE" | "MOVE" | "LINK" | "UNLINK";
    readonly target?: { readonly type: string; readonly id: string };
    readonly changes: readonly {
      readonly path: string;
      readonly kind: "SET" | "ADD" | "REMOVE" | "MOVE";
    }[];
  }>;
}

export interface FileUpdateWorkflowInput {
  readonly fileId: string;
  readonly operations: readonly FileUpdateOperation[];
  readonly context: FileWorkflowContext;
}

export interface FileUpdateWorkflowResult {
  readonly file: { readonly id: string } | null;
  readonly operationResults: readonly FileOperationResult[];
  readonly userErrors: readonly UserError[];
}
