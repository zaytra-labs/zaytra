import { isDeepStrictEqual } from "node:util";
import { validUserMeta } from "../../../kernel/userMetadata.js";
import {
  BaseScript,
  ZodSchema,
  ValidationError,
  toUserErrors,
} from "../../../kernel/BaseScript.js";
import {
  fileUpdateSchema,
  type FileUpdateParams,
  type FileUpdateResult,
} from "../dto/FileUpdateDto.js";

export class FileUpdateScript extends BaseScript<FileUpdateParams, FileUpdateResult> {
  @ZodSchema(fileUpdateSchema)
  protected async execute(params: FileUpdateParams): Promise<FileUpdateResult> {
    if (params.previewFileId) {
      await this.repository.file.lockGraph(this.projectId, [params.id, params.previewFileId]);
    } else {
      await this.repository.file.lockById(params.id);
    }

    // 1. Find file by ID (any state to block DELETING)
    const existingFile = await this.findProjectFile(params.id, true);

    // 2. Check that file exists
    if (!existingFile) {
      this.logger.warn({ fileId: params.id }, "FileUpdateScript: file not found");
      return {
        file: null,
        changed: false,
        userErrors: [
          {
            message: "File not found",
            field: ["id"],
            code: "NOT_FOUND",
          },
        ],
      };
    }

    // 3. Check deletion state
    const deletionState = await this.repository.fileDeletionState.findByFileId(params.id);
    if (!deletionState) {
      throw new Error("MEDIA_MISSING_LIFECYCLE");
    }
    if (deletionState.deletionState === "DELETING") {
      return {
        file: null,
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
    if (deletionState && deletionState.deletionState !== "ACTIVE") {
      return {
        file: null,
        changed: false,
        userErrors: [
          {
            message: "File not found",
            field: ["id"],
            code: "NOT_FOUND",
          },
        ],
      };
    }

    // 3. Build update data (only include provided fields)
    const updateData: {
      altText?: string | null;
      originalName?: string | null;
      meta?: Record<string, unknown> | null;
      mediaType?: typeof params.mediaType;
      previewFileId?: string | null;
      thumbhash?: string | null;
      processingStatus?: typeof params.processingStatus;
      processingError?: string | null;
    } = {};

    if (params.altText !== undefined) {
      updateData.altText = params.altText;
    }
    if (params.originalName !== undefined) {
      updateData.originalName = params.originalName;
    }
    if (params.meta !== undefined && params.meta !== null && !validUserMeta(params.meta)) {
      return {
        file: null,
        changed: false,
        userErrors: [
          { field: ["meta"], code: "INVALID_META", message: "Invalid or reserved metadata" },
        ],
      };
    }
    if (params.meta !== undefined) {
      updateData.meta = params.meta;
    }
    if (params.mediaType !== undefined) {
      if (
        params.mediaType === "EXTERNAL_VIDEO" &&
        existingFile.provider !== "YOUTUBE" &&
        existingFile.provider !== "VIMEO"
      ) {
        return {
          file: null,
          changed: false,
          userErrors: [
            {
              message: "External video media type requires a YouTube or Vimeo provider",
              field: ["mediaType"],
              code: "INVALID_MEDIA_TYPE",
            },
          ],
        };
      }
      updateData.mediaType = params.mediaType;
    }
    if (params.previewFileId !== undefined) {
      if (params.previewFileId === params.id) {
        return {
          file: null,
          changed: false,
          userErrors: [
            {
              message: "A file cannot be its own preview",
              field: ["previewFileId"],
              code: "SELF_REFERENCE",
            },
          ],
        };
      }
      if (params.previewFileId) {
        if (
          await this.repository.file.createsCycle(
            params.id,
            params.previewFileId,
            existingFile.assetGroupId,
          )
        ) {
          return {
            file: null,
            changed: false,
            userErrors: [
              {
                field: ["previewFileId"],
                code: "CYCLIC_MEDIA_REFERENCE",
                message: "A preview relationship cannot form a cycle",
              },
            ],
          };
        }
        const preview = await this.findProjectFile(params.previewFileId);
        if (!preview || preview.mediaType !== "IMAGE") {
          return {
            file: null,
            changed: false,
            userErrors: [
              {
                message: "Preview must be an active image from the current project",
                field: ["previewFileId"],
                code: "INVALID_PREVIEW",
              },
            ],
          };
        }
      }
      updateData.previewFileId = params.previewFileId;
    }
    if (params.thumbhash !== undefined) {
      updateData.thumbhash = params.thumbhash;
    }
    if (params.processingStatus !== undefined) {
      if (params.processingError && params.processingStatus !== "FAILED") {
        return {
          file: null,
          changed: false,
          userErrors: [
            {
              message: "processingError can only be set for a failed file",
              field: ["processingError"],
              code: "INVALID_PROCESSING_STATE",
            },
          ],
        };
      }
      const next = params.processingStatus;
      const allowed: Record<string, string[]> = {
        PENDING: ["PROCESSING", "FAILED"],
        PROCESSING: ["READY", "FAILED"],
        FAILED: ["PENDING", "PROCESSING"],
        READY: ["READY"],
      };
      if (
        !allowed[existingFile.processingStatus]?.includes(next) ||
        (next === "FAILED" && !params.processingError?.trim())
      ) {
        return {
          file: null,
          changed: false,
          userErrors: [
            {
              field: ["processingStatus"],
              code: "INVALID_PROCESSING_TRANSITION",
              message: "Invalid processing transition",
            },
          ],
        };
      }
      if (next === "READY" && existingFile.processingStatus !== "READY") {
        const provider =
          existingFile.provider === "S3"
            ? await this.repository.s3Object.findByFileId(params.id)
            : await this.repository.externalMedia.findByFileId(params.id);
        if (!provider) {
          return {
            file: null,
            changed: false,
            userErrors: [
              {
                field: ["processingStatus"],
                code: "INVALID_PROCESSING_STATE",
                message: "Missing provider metadata",
              },
            ],
          };
        }
      }
      if (next !== existingFile.processingStatus) {
        updateData.processingStatus = next;
      }
      if (
        updateData.processingStatus &&
        params.processingError === undefined &&
        params.processingStatus !== "FAILED"
      ) {
        updateData.processingError = null;
      }
    }
    if (
      params.processingError &&
      /(?:https?:\/\/|bearer\s+|(?:password|token|secret|signature)\s*[:=])/i.test(
        params.processingError,
      )
    ) {
      return {
        file: null,
        changed: false,
        userErrors: [
          {
            field: ["processingError"],
            code: "INVALID_PROCESSING_STATE",
            message: "Unsafe processing diagnostic",
          },
        ],
      };
    }
    if (params.processingError !== undefined) {
      if (
        params.processingError &&
        (params.processingStatus ?? existingFile.processingStatus) !== "FAILED"
      ) {
        return {
          file: null,
          changed: false,
          userErrors: [
            {
              message: "processingError can only be set for a failed file",
              field: ["processingError"],
              code: "INVALID_PROCESSING_STATE",
            },
          ],
        };
      }
      updateData.processingError = params.processingError;
    }

    for (const key of Object.keys(updateData) as (keyof typeof updateData)[]) {
      if (isDeepStrictEqual(updateData[key], existingFile[key])) {
        delete updateData[key];
      }
    }
    // Check if there are any updates to make
    if (Object.keys(updateData).length === 0) {
      this.logger.info({ fileId: params.id }, "FileUpdateScript: no changes to apply");
      return {
        file: { id: existingFile.id },
        changed: false,
        userErrors: [],
      };
    }

    // 4. Update the file
    const updatedFile = await this.repository.file.update(params.id, updateData);

    if (!updatedFile) {
      this.logger.error({ fileId: params.id }, "FileUpdateScript: update failed unexpectedly");
      return {
        file: null,
        changed: false,
        userErrors: [
          {
            message: "Failed to update file",
            code: "INTERNAL_ERROR",
          },
        ],
      };
    }

    this.logger.info({ fileId: updatedFile.id }, "FileUpdateScript: completed successfully");

    return {
      file: { id: updatedFile.id },
      changed: true,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): FileUpdateResult {
    if (error instanceof ValidationError) {
      return { file: null, changed: false, userErrors: toUserErrors(error) };
    }
    throw error;
  }
}
