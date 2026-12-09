import {
  BaseScript,
  ZodSchema,
  ValidationError,
  toUserErrors,
} from "../../../kernel/BaseScript.js";
import {
  fileDeleteSchema,
  type FileDeleteParams,
  type FileDeleteResult,
} from "../dto/FileDeleteDto.js";

export class FileDeleteScript extends BaseScript<FileDeleteParams, FileDeleteResult> {
  @ZodSchema(fileDeleteSchema)
  protected async execute(params: FileDeleteParams): Promise<FileDeleteResult> {
    const file = await this.findProjectFile(params.id, true);
    if (!file) {
      return {
        deletedFileId: null,
        changed: false,
        userErrors: [
          {
            message: "File not found",
            field: ["id"],
            code: "FILE_NOT_FOUND",
          },
        ],
      };
    }

    const deletionState = await this.repository.fileDeletionState.findByFileId(params.id);

    if (deletionState?.deletionState === "DELETING") {
      return {
        deletedFileId: null,
        changed: false,
        userErrors: [
          {
            message: "File is currently being deleted",
            field: ["id"],
            code: "FILE_BEING_DELETED",
          },
        ],
      };
    }

    // Soft delete: set deletedAt on file and state on deletion state
    const changed = !deletionState || deletionState.deletionState === "ACTIVE";
    if (changed) {
      await this.repository.file.softDelete(params.id);
      await this.repository.fileDeletionState.softDeleteIfEligible(params.id);
    }

    return {
      deletedFileId: file.id,
      changed,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): FileDeleteResult {
    if (error instanceof ValidationError) {
      return { deletedFileId: null, changed: false, userErrors: toUserErrors(error) };
    }
    throw error;
  }
}
