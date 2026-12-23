import { moveToTrash } from "../../../lifecycle/FileLifecycle.js";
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
    await this.repository.file.lockById(params.id);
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

    const result = await moveToTrash(this.repository, params.id, !!params.permanent);
    if (!result.ok) {
      return {
        deletedFileId: null,
        changed: false,
        usage: result.usage,
        userErrors: [{ field: ["id"], code: result.code, message: result.message }],
      };
    }
    return {
      deletedFileId: file.id,
      generation: result.generation,
      changed: result.changed,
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
