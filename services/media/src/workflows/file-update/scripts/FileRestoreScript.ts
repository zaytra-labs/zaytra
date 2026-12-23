import { BaseScript, ZodSchema, ValidationError } from "../../../kernel/BaseScript.js";
import {
  fileRestoreSchema,
  type FileRestoreParams,
  type FileRestoreResult,
} from "../dto/FileRestoreDto.js";

export class FileRestoreScript extends BaseScript<FileRestoreParams, FileRestoreResult> {
  @ZodSchema(fileRestoreSchema)
  protected async execute(params: FileRestoreParams): Promise<FileRestoreResult> {
    const references = await this.repository.file.lockRestoreGraph(this.projectId, params.id);
    const file = await this.findProjectFile(params.id, true);
    if (!file) {
      return { error: "FILE_NOT_FOUND" };
    }

    const state = await this.repository.fileDeletionState.findByFileId(params.id);
    if (!state || state.deletionState === "ACTIVE") {
      return { error: "INVALID_STATE" };
    }
    if (state.deletionState === "DELETING") {
      return { error: "FILE_BEING_DELETED" };
    }
    if (!references) {
      return { error: "RESTORE_CONFLICT" };
    }
    for (const key of [file.idempotencyKey, file.sourceUrl]) {
      if (key) {
        await this.repository.file.lockContentIdentity(file.assetGroupId, key);
      }
    }
    if (
      (file.idempotencyKey &&
        (await this.repository.file.findByIdempotencyKey(
          file.assetGroupId,
          file.idempotencyKey,
        ))) ||
      (file.sourceUrl &&
        (await this.repository.file.findBySourceUrl(file.assetGroupId, file.sourceUrl)))
    ) {
      return { error: "RESTORE_CONFLICT" };
    }
    const result = await this.repository.fileDeletionState.restore(params.id);
    if (!result.success) {
      return { error: result.error };
    }

    // Clear deletedAt on file
    await this.repository.file.restore(params.id);

    const restored = await this.findProjectFile(params.id);
    if (!restored) {
      throw new Error("MEDIA_RESTORE_CONFLICT");
    }

    return { file: restored };
  }

  protected handleError(error: unknown): FileRestoreResult {
    if (error instanceof ValidationError) {
      return { error: "VALIDATION_ERROR" };
    }
    throw error;
  }
}
