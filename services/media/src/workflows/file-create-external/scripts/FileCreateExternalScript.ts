import {
  BaseScript,
  ZodSchema,
  ValidationError,
  toUserErrors,
} from "../../../kernel/BaseScript.js";
import type { FileProvider } from "../../../repositories/index.js";
import {
  fileCreateExternalSchema,
  type FileCreateExternalParams,
  type FileCreateExternalResult,
} from "../dto/FileCreateExternalDto.js";
import { validateExternalFile } from "../validateExternalFile.js";

const VALID_PROVIDERS = ["YOUTUBE", "VIMEO", "URL"] as const;
type ExternalProvider = (typeof VALID_PROVIDERS)[number];

function isValidProvider(provider: string): provider is ExternalProvider {
  return VALID_PROVIDERS.includes(provider as ExternalProvider);
}

function getMimeTypeForProvider(provider: string): string {
  switch (provider) {
    case "YOUTUBE":
    case "VIMEO":
      return "video/mp4";
    case "URL":
    default:
      return "application/octet-stream";
  }
}

export class FileCreateExternalScript extends BaseScript<
  FileCreateExternalParams,
  FileCreateExternalResult
> {
  @ZodSchema(fileCreateExternalSchema)
  protected async execute(params: FileCreateExternalParams): Promise<FileCreateExternalResult> {
    // 1. Validate everything that needs no database, before the asset group is created
    if (!isValidProvider(params.provider)) {
      this.logger.warn({ provider: params.provider }, "FileCreateExternalScript: invalid provider");
      return {
        file: null,
        created: false,
        userErrors: [
          {
            message: `Invalid provider. Must be one of: ${VALID_PROVIDERS.join(", ")}`,
            field: ["provider"],
            code: "INVALID_PROVIDER",
          },
        ],
      };
    }
    const userErrors = validateExternalFile(params, {
      projectId: this.projectId,
      organizationId: this.context.project.organizationId,
    });
    if (userErrors.length) {
      return { file: null, created: false, userErrors };
    }

    // Resolve asset group ID from project context (ownerType = "project", ownerId = projectId)
    const assetGroup = await this.getOrCreateProjectAssetGroup();
    const assetGroupId = assetGroup.id;

    this.logger.info(
      { externalId: params.externalId, projectId: this.projectId, assetGroupId },
      "FileCreateExternalScript: starting",
    );

    // 2. Check idempotency key
    if (params.idempotencyKey) {
      await this.repository.file.lockContentIdentity(assetGroupId, params.idempotencyKey);
      const existingFile = await this.repository.file.findByIdempotencyKey(
        assetGroupId,
        params.idempotencyKey,
      );

      if (existingFile) {
        this.logger.info(
          { fileId: existingFile.id, idempotencyKey: params.idempotencyKey },
          "FileCreateExternalScript: returning existing file by idempotency key",
        );
        return {
          file: { id: existingFile.id },
          created: false,
          userErrors: [],
        };
      }
    }

    // 3. Check for an existing file of the provider by externalId (deduplication)
    await this.repository.file.lockContentIdentity(
      assetGroupId,
      `${params.provider}:${params.externalId}`,
    );
    const existing = await this.repository.externalMedia.findActive(
      assetGroupId,
      params.provider,
      params.externalId,
    );
    if (existing) {
      this.logger.info(
        { fileId: existing.fileId, externalId: params.externalId },
        "FileCreateExternalScript: returning existing file by external ID",
      );
      return { file: { id: existing.fileId }, created: false, userErrors: [] };
    }

    // 4. Determine MIME type based on provider
    const mimeType = getMimeTypeForProvider(params.provider);

    await this.repository.file.lockContentIdentity(assetGroupId, params.url);
    if (await this.repository.file.findBySourceUrl(assetGroupId, params.url)) {
      return {
        file: null,
        created: false,
        userErrors: [
          {
            field: ["url"],
            message: "Another file already owns this URL",
            code: "SOURCE_URL_CONFLICT",
          },
        ],
      };
    }
    // 5. Create record in `files` table
    const file = await this.repository.file.create(assetGroupId, {
      provider: params.provider as FileProvider,
      url: params.url,
      mimeType,
      sizeBytes: 0,
      originalName: params.originalName ?? null,
      width: params.width ?? null,
      height: params.height ?? null,
      durationMs: params.durationMs ?? null,
      altText: params.altText ?? null,
      sourceUrl: params.url,
      idempotencyKey: params.idempotencyKey ?? null,
      isProcessed: true,
    });

    // 6. Create record in `externalMedia` table
    await this.repository.externalMedia.create(assetGroupId, {
      fileId: file.id,
      externalId: params.externalId,
      providerMeta: {
        ...params.providerMeta,
        thumbnailUrl: params.thumbnailUrl || undefined,
      },
    });

    // 7. Create deletion state record
    await this.repository.fileDeletionState.create(file.id);

    this.logger.info({ fileId: file.id }, "FileCreateExternalScript: completed successfully");

    return {
      file: { id: file.id },
      created: true,
      userErrors: [],
    };
  }

  protected handleError(error: unknown): FileCreateExternalResult {
    if (error instanceof ValidationError) {
      return { file: null, created: false, userErrors: toUserErrors(error) };
    }
    throw error;
  }
}
