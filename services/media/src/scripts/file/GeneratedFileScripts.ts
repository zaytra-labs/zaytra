import { moveToTrash } from "../../lifecycle/FileLifecycle.js";
import crypto from "node:crypto";
import { BaseScript } from "../../kernel/BaseScript.js";
import { ManagedUpload, UploadConflict } from "../../repositories/ManagedUpload.js";
import { requestRemoval } from "../../lifecycle/requestRemoval.js";
import type {
  DeleteOwnedFilesParams,
  DeleteOwnedFilesResult,
  UploadGeneratedFileParams,
  UploadGeneratedFileResult,
} from "./dto/index.js";

import { generatedGrant, uploadFailure } from "../../repositories/StorageCapacity.js";

export class UploadGeneratedFileScript extends BaseScript<
  UploadGeneratedFileParams,
  UploadGeneratedFileResult
> {
  protected async execute(params: UploadGeneratedFileParams): Promise<UploadGeneratedFileResult> {
    if (params.owner.type !== "project") {
      return failure("Generated artifacts must belong to a project", "INVALID_OWNER");
    }
    if (!params.idempotencyKey.trim()) {
      return failure("Idempotency key is required", "INVALID_IDEMPOTENCY_KEY");
    }
    if (!params.mimeType.trim() || !params.filename.trim()) {
      return failure("Filename and MIME type are required", "INVALID_FILE_METADATA");
    }
    const encodedChunks = (params.contentChunksBase64 ?? [params.contentBase64 ?? ""]).map(
      normalizeBase64,
    );
    const contentLength = encodedChunks.reduce(
      (total, chunk) => total + decodedBase64Length(chunk),
      0,
    );
    // Bound decoding by the caller grant. ManagedUpload checks current policy after replay.
    const maxBytes = generatedGrant(params.maxBytes);
    if (contentLength === 0 || contentLength > maxBytes) {
      return failure(
        `Generated file must contain between 1 and ${maxBytes} bytes`,
        "INVALID_FILE_SIZE",
      );
    }

    const group = await this.repository.assetGroup.findByOwner("project", params.owner.id);
    const organizationId = params.organizationId ?? group?.organizationId;
    if (
      !params.privateOwner ||
      !organizationId ||
      (group && group.organizationId !== organizationId)
    ) {
      return failure("Missing verified owner", "INVALID_OWNER");
    }
    const managed = new ManagedUpload(this.repository, this.services.storage);
    const owner = { ownerType: "project" as const, ownerId: params.owner.id, organizationId };
    const content = Buffer.concat(encodedChunks.map((chunk) => Buffer.from(chunk, "base64")));
    const link = {
      ownerType: params.owner.type,
      ownerId: params.owner.id,
      role: params.role,
      ...params.entityRef,
    };
    const key = crypto
      .createHash("sha256")
      .update(
        JSON.stringify([
          organizationId,
          params.owner.id,
          params.privateOwner,
          params.idempotencyKey,
        ]),
      )
      .digest("hex");
    const fingerprint = crypto
      .createHash("sha256")
      .update(
        JSON.stringify([
          params.mimeType,
          params.filename,
          params.role,
          params.entityRef.service,
          params.entityRef.entityType,
          params.entityRef.entityId,
          params.expiresAt ?? null,
          !!params.evidence,
        ]),
      )
      .update(content)
      .digest("hex");
    if (content.byteLength !== contentLength || content.byteLength > maxBytes) {
      return failure("Invalid generated file length", "INVALID_FILE_SIZE");
    }
    const file = await managed.upload(
      owner,
      content,
      {
        origin: "GENERATED",
        evidence: params.evidence,
        access: "PRIVATE",
        privateOwner: params.privateOwner,
        expiresAt: params.expiresAt,
        mimeType: params.mimeType,
        originalName: safeFilename(params.filename),
        ext: extensionFor(params.filename, params.mimeType),
        mediaType: "GENERIC_FILE",
      },
      { key, fingerprint, link },
    );
    return { fileId: file.id, userErrors: [] };
  }

  protected handleError(error: unknown): UploadGeneratedFileResult {
    const cause = uploadFailure(error);
    if (cause) {
      return failure(cause.message, cause.code);
    }
    if (error instanceof UploadConflict) {
      return failure(
        "Generated file request conflicts with an earlier command",
        "IDEMPOTENCY_CONFLICT",
      );
    }
    return failure("Failed to upload generated file", "INTERNAL_ERROR");
  }
}

export class DeleteOwnedFilesScript extends BaseScript<
  DeleteOwnedFilesParams,
  DeleteOwnedFilesResult
> {
  protected async execute(params: DeleteOwnedFilesParams): Promise<DeleteOwnedFilesResult> {
    const acceptedIds: string[] = [];
    const errors: DeleteOwnedFilesResult["errors"] = [];
    for (const fileId of new Set(params.fileIds)) {
      const target = await this.repository.txManager.run(async () => {
        await this.repository.file.lockById(fileId);
        const file = await this.repository.file.findByOwner(
          fileId,
          params.owner.type,
          params.owner.id,
          true,
        );
        if (
          !file ||
          file.access !== "PRIVATE" ||
          !params.privateOwner ||
          file.privateOwner !== params.privateOwner
        ) {
          return null;
        }
        const group = await this.repository.assetGroup.findById(file.assetGroupId);
        if (
          !group?.organizationId ||
          (params.organizationId && params.organizationId !== group.organizationId)
        ) {
          return null;
        }
        const state = await moveToTrash(this.repository, fileId, !!params.permanent);
        if (!state.ok) {
          return { code: state.code };
        }
        return { fileId, organizationId: group.organizationId, generation: state.generation };
      });
      if (!target) {
        errors.push({ fileId, code: "FILE_NOT_FOUND" });
        continue;
      }
      if ("code" in target) {
        errors.push({ fileId, code: target.code! });
        continue;
      }
      if (params.permanent) {
        try {
          const result = await requestRemoval(this.services.broker, target, crypto.randomUUID());
          if (!result.deleted) {
            throw new Error("Incomplete deletion");
          }
        } catch {
          errors.push({ fileId, code: "FILE_DELETE_INCOMPLETE" });
          continue;
        }
      }
      acceptedIds.push(fileId);
    }
    return { acceptedIds, errors };
  }

  protected handleError(_error: unknown): DeleteOwnedFilesResult {
    return {
      acceptedIds: [],
      errors: [{ fileId: "", code: "INTERNAL_ERROR" }],
    };
  }
}

function normalizeBase64(value: string): string {
  const normalized = value.replace(/\s+/g, "");
  if (!normalized || normalized.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(normalized)) {
    throw new Error("Generated file content is not valid base64");
  }
  return normalized;
}

function decodedBase64Length(value: string): number {
  return (value.length / 4) * 3 - Number(value.endsWith("=")) - Number(value.endsWith("=="));
}

function extensionFor(filename: string, mimeType: string): string {
  const extension = filename.trim().split(".").pop()?.toLowerCase();
  if (extension && /^[a-z0-9]{1,16}$/.test(extension)) {
    return extension;
  }
  return mimeType === "application/json" ? "json" : "bin";
}

function safeFilename(value: string): string {
  return (
    value
      .replace(/[\r\n"\\/]/g, "_")
      .trim()
      .slice(0, 255) || "artifact.bin"
  );
}

function failure(message: string, code: string): UploadGeneratedFileResult {
  return { fileId: null, userErrors: [{ field: [], message, code }] };
}
