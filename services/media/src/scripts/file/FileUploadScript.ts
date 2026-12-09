import crypto from "node:crypto";
import type { FileUpload } from "graphql-upload-minimal";
import { BaseScript, Transactional } from "../../kernel/BaseScript.js";
import {
  ALLOWED_IMAGE_UPLOAD_MIME_TYPES,
  ALLOWED_UPLOAD_MIME_TYPES,
  analyzeMedia,
} from "../../infrastructure/media/index.js";
import { buildPublicUrl, getBucketName, getS3Client } from "../../infrastructure/s3/index.js";

const MAX_UPLOAD_BYTES = 50 * 1024 * 1024;

export interface FileUploadParams {
  readonly file: Promise<FileUpload>;
  readonly altText?: string;
  readonly privateEvidence?: boolean;
  readonly owner?: {
    readonly type: "project" | "user_profile";
    readonly id: string;
  };
}

export interface FileUploadResult {
  readonly file: { id: string } | null;
  readonly userErrors: Array<{ message: string; field?: string[]; code?: string }>;
}

export class FileUploadScript extends BaseScript<FileUploadParams, FileUploadResult> {
  @Transactional()
  protected async execute(params: FileUploadParams): Promise<FileUploadResult> {
    const upload = await params.file;
    const chunks: Buffer[] = [];
    let sizeBytes = 0;

    for await (const chunk of upload.createReadStream()) {
      const buffer = Buffer.from(chunk);
      sizeBytes += buffer.length;
      if (sizeBytes > MAX_UPLOAD_BYTES) {
        return failure("File exceeds the 50 MB upload limit", "FILE_TOO_LARGE", ["file"]);
      }
      chunks.push(buffer);
    }

    if (sizeBytes === 0) {
      return failure("File is empty", "EMPTY_FILE", ["file"]);
    }

    const content = Buffer.concat(chunks);
    const metadata = await analyzeMedia(content, upload.mimetype);
    const allowedMimeTypes =
      params.owner?.type === "user_profile"
        ? ALLOWED_IMAGE_UPLOAD_MIME_TYPES
        : ALLOWED_UPLOAD_MIME_TYPES;
    if (!allowedMimeTypes.has(metadata.mimeType)) {
      return failure("File type is not supported", "UNSUPPORTED_FILE_TYPE", ["file"]);
    }

    const owner = params.owner ?? { type: "project" as const, id: this.projectId };
    const assetGroup =
      (await this.repository.assetGroup.findByOwner(owner.type, owner.id)) ??
      (await this.repository.assetGroup.create({
        ownerType: owner.type,
        ownerId: owner.id,
      }));
    const bucketName = getBucketName();
    const bucket = await this.repository.bucket.getDefault(bucketName);
    const filename = safeFilename(upload.filename);
    const objectKey = `${owner.id}/uploads/${crypto.randomUUID()}.${metadata.ext}`;
    const contentHash = crypto.createHash("sha256").update(content).digest("hex");
    const s3 = getS3Client();
    let stored = false;

    try {
      const storedObject = await s3.putObject(bucketName, objectKey, content, sizeBytes, {
        "Content-Type": metadata.mimeType,
        "x-amz-meta-content-hash": contentHash,
        "x-amz-meta-original-name": encodeURIComponent(filename),
      });
      stored = true;

      const file = await this.repository.file.create(assetGroup.id, {
        provider: "S3",
        url: buildPublicUrl(objectKey),
        mimeType: metadata.mimeType,
        ext: metadata.ext,
        sizeBytes,
        originalName: filename,
        width: metadata.width ?? null,
        height: metadata.height ?? null,
        durationMs: null,
        altText: params.altText ?? null,
        sourceUrl: null,
        isProcessed: true,
        ...(params.privateEvidence ? { meta: { access: "PRIVATE", privateEvidence: true } } : {}),
      });
      await this.repository.s3Object.create(assetGroup.id, {
        fileId: file.id,
        bucketId: bucket.id,
        objectKey,
        etag: storedObject.etag,
        storageClass: "STANDARD",
      });
      await this.repository.fileDeletionState.create(file.id);

      return { file: { id: file.id }, userErrors: [] };
    } catch (error) {
      if (stored) {
        await s3.removeObject(bucketName, objectKey).catch(() => undefined);
      }
      throw error;
    }
  }

  protected handleError(_error: unknown): FileUploadResult {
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
