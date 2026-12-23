import { readManagedBytes } from "../../infrastructure/media/readManagedBytes.js";
import { fileCeiling, tooLarge, uploadFailure } from "../../repositories/StorageCapacity.js";
import { ManagedUpload } from "../../repositories/ManagedUpload.js";
import type { FileUpload } from "graphql-upload-minimal";
import { BaseScript } from "../../kernel/BaseScript.js";
import {
  ALLOWED_IMAGE_UPLOAD_MIME_TYPES,
  ALLOWED_UPLOAD_MIME_TYPES,
  analyzeMedia,
} from "../../infrastructure/media/index.js";

export interface FileUploadParams {
  readonly file: Promise<FileUpload>;
  readonly altText?: string;

  readonly owner?: {
    readonly type: "project" | "organization" | "user_profile";
    readonly id: string;
  };
}

export interface FileUploadResult {
  readonly file: { id: string } | null;
  readonly userErrors: Array<{ message: string; field?: string[]; code?: string }>;
}

export class FileUploadScript extends BaseScript<FileUploadParams, FileUploadResult> {
  protected async execute(params: FileUploadParams): Promise<FileUploadResult> {
    const upload = await params.file;
    const owner = params.owner ?? { type: "project" as const, id: this.projectId };
    let organizationId: string | null = null;
    if (owner.type === "project") {
      organizationId = this.context.project.organizationId;
    } else if (owner.type === "organization") {
      organizationId = owner.id;
    }
    const resource = { ownerType: owner.type, ownerId: owner.id, organizationId };
    const managed = new ManagedUpload(this.repository, this.services.storage);
    return managed.withStream(resource, fileCeiling(), async (stream) => {
      const declared = (upload as FileUpload & { size?: number }).size;
      const reader = upload.createReadStream();
      let content: Buffer;
      try {
        content = await readManagedBytes(reader, declared, stream.max, tooLarge, stream);
      } catch (error) {
        reader.destroy();
        throw error;
      }
      if (!content.length) {
        return failure("File is empty", "EMPTY_FILE", ["file"]);
      }
      const metadata = await analyzeMedia(content, upload.mimetype);
      const allowed =
        owner.type === "project" ? ALLOWED_UPLOAD_MIME_TYPES : ALLOWED_IMAGE_UPLOAD_MIME_TYPES;
      if (!allowed.has(metadata.mimeType)) {
        return failure("File type is not supported", "UNSUPPORTED_FILE_TYPE", ["file"]);
      }

      const file = await managed.upload(
        resource,
        content,
        {
          origin: "UPLOAD",
          mimeType: metadata.mimeType,
          ext: metadata.ext,
          originalName: safeFilename(upload.filename),
          width: metadata.width,
          height: metadata.height,
          altText: params.altText ?? null,
        },
        undefined,
        stream,
      );
      return { file: { id: file.id }, userErrors: [] };
    });
  }

  protected handleError(error: unknown): FileUploadResult {
    if (error && typeof error === "object" && "statusCode" in error && error.statusCode === 413) {
      return failure("File exceeds its size limit", "FILE_TOO_LARGE", ["file"]);
    }
    const cause = uploadFailure(error);
    if (cause) {
      return failure(cause.message, cause.code, ["file"]);
    }
    return failure("Failed to upload file", "INTERNAL_ERROR");
  }
}

function safeFilename(value: string): string {
  return (
    value
      .replace(/[\r\n"\\/]/g, "_")
      .trim()
      .slice(0, 255) || "upload.bin"
  );
}

function failure(message: string, code: string, field?: string[]): FileUploadResult {
  return { file: null, userErrors: [{ message, code, field }] };
}
