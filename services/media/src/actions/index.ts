import { Injectable } from "@nestjs/common";
import type { Media, UserError } from "@zaytra/broker-contracts";
import {
  BrokerActions,
  InjectBroker,
  ServiceBroker,
  Action,
  ZodSchema,
  type BrokerCallContext,
} from "@zaytra/service-runtime";
import { z } from "zod";
import { Kernel } from "../kernel/Kernel.js";
import { CdnDeliveryService } from "../infrastructure/cdn/CdnDeliveryService.js";
import { getS3Client } from "../infrastructure/s3/client.js";
import { AssetGroupCreateScript } from "../scripts/assetGroup/AssetGroupCreateScript.js";
import { AssetGroupDeleteScript } from "../scripts/assetGroup/AssetGroupDeleteScript.js";
import { AssetGroupGetScript } from "../scripts/assetGroup/AssetGroupGetScript.js";
import {
  assetGroupCreateSchema,
  type AssetGroupCreateParams,
  type AssetGroupCreateResult,
} from "../scripts/assetGroup/dto/AssetGroupCreateDto.js";
import {
  assetGroupDeleteSchema,
  type AssetGroupDeleteParams,
  type AssetGroupDeleteResult,
} from "../scripts/assetGroup/dto/AssetGroupDeleteDto.js";
import {
  assetGroupGetSchema,
  type AssetGroupGetParams,
  type AssetGroupGetResult,
} from "../scripts/assetGroup/dto/AssetGroupGetDto.js";
import { FileLinkScript } from "../scripts/backRef/FileLinkScript.js";
import { FileUnlinkScript } from "../scripts/backRef/FileUnlinkScript.js";
import { FileLinkManyScript } from "../scripts/backRef/FileLinkManyScript.js";
import { FileUnlinkManyScript } from "../scripts/backRef/FileUnlinkManyScript.js";
import { EntityDeletedScript } from "../scripts/backRef/EntityDeletedScript.js";
import { SyncEntityFilesScript } from "../scripts/backRef/SyncEntityFilesScript.js";
import {
  entityRefSchema,
  fileOwnerRefSchema,
  fileLinkSchema,
  validateOwnedFileSchema,
  fileUnlinkSchema,
  fileLinkManySchema,
  fileUnlinkManySchema,
  entityDeletedSchema,
  syncEntityFilesSchema,
  type FileLinkParams,
  type FileLinkResult,
  type ValidateOwnedFileParams,
  type ValidateOwnedFileResult,
  type FileUnlinkParams,
  type FileUnlinkResult,
  type FileLinkManyParams,
  type FileLinkManyResult,
  type FileUnlinkManyParams,
  type FileUnlinkManyResult,
  type EntityDeletedParams,
  type EntityDeletedResult,
  type SyncEntityFilesParams,
  type SyncEntityFilesResult,
} from "../scripts/backRef/dto/index.js";
import {
  DeleteOwnedFilesScript,
  UploadGeneratedFileScript,
} from "../scripts/file/GeneratedFileScripts.js";
import {
  deleteOwnedFilesSchema,
  uploadGeneratedFileSchema,
  type DeleteOwnedFilesParams,
  type DeleteOwnedFilesResult,
  type UploadGeneratedFileParams,
  type UploadGeneratedFileResult,
} from "../scripts/file/dto/GeneratedFileDto.js";

const projectAssetGroupCommandSchema = z.object({
  projectId: z.string().uuid(),
  organizationId: z.string().uuid(),
  userId: z.string().trim().min(1).max(128),
});

function requiredErrorFields(
  errors: readonly {
    readonly message: string;
    readonly field?: string[];
    readonly code?: string;
  }[],
): UserError[] {
  return errors.map((error) => ({ ...error, field: error.field ?? [] }));
}

const PRIVATE_READ_LIMIT_BYTES = 10 * 1024 * 1024;
const LARGE_GENERATED_FILES_SCOPE = "media.largeGeneratedFiles";
const LARGE_GENERATED_FILE_BYTES = 20 * 1024 * 1024;

/**
 * Media broker actions registered with @Action decorator.
 * Each method decorated with @Action is automatically registered
 * as a broker action when the module initializes.
 */
@Injectable()
export class MediaBrokerActions extends BrokerActions {
  constructor(@InjectBroker("media") broker: ServiceBroker) {
    super(broker);
  }

  private get kernel(): Kernel {
    return Kernel.getInstance();
  }

  /**
   * Action: createAssetGroup - creates a media asset group for an owner entity
   */
  @Action("createAssetGroup")
  @ZodSchema(assetGroupCreateSchema)
  async createAssetGroup(params: AssetGroupCreateParams): Promise<Media.CreateAssetGroupResult> {
    const result: AssetGroupCreateResult = await this.kernel.runScript(
      AssetGroupCreateScript,
      params,
    );
    return { ...result, userErrors: requiredErrorFields(result.userErrors) };
  }

  /**
   * Action: deleteAssetGroup - deletes a media asset group and all its files
   */
  @Action("deleteAssetGroup")
  @ZodSchema(assetGroupDeleteSchema)
  async deleteAssetGroup(params: AssetGroupDeleteParams): Promise<Media.DeleteAssetGroupResult> {
    const result: AssetGroupDeleteResult = await this.kernel.runScript(
      AssetGroupDeleteScript,
      params,
    );
    return { ...result, userErrors: requiredErrorFields(result.userErrors) };
  }

  /** Project-owned provisioning boundary with explicit tenant and actor context. */
  @Action("provisionProjectAssetGroup")
  @ZodSchema(projectAssetGroupCommandSchema)
  async provisionProjectAssetGroup(
    params: Media.ProvisionProjectAssetGroupParams,
    context: BrokerCallContext,
  ): Promise<Media.ProvisionProjectAssetGroupResult> {
    this.assertProjectCaller(context);
    const result = await this.kernel.runScript(
      AssetGroupCreateScript,
      { ownerType: "project", ownerId: params.projectId },
      {
        projectId: params.projectId,
        organizationId: params.organizationId,
        userId: params.userId,
        requestId: `project-provision:${params.projectId}`,
      },
    );
    return { ...result, userErrors: requiredErrorFields(result.userErrors) };
  }

  /** Idempotent compensation for provisionProjectAssetGroup. */
  @Action("removeProjectAssetGroup")
  @ZodSchema(projectAssetGroupCommandSchema)
  async removeProjectAssetGroup(
    params: Media.RemoveProjectAssetGroupParams,
    context: BrokerCallContext,
  ): Promise<Media.RemoveProjectAssetGroupResult> {
    this.assertProjectCaller(context);
    const result = await this.kernel.runScript(
      AssetGroupDeleteScript,
      { ownerType: "project", ownerId: params.projectId },
      {
        projectId: params.projectId,
        organizationId: params.organizationId,
        userId: params.userId,
        requestId: `project-provision-compensation:${params.projectId}`,
      },
    );
    return { ...result, userErrors: requiredErrorFields(result.userErrors) };
  }

  /**
   * Action: getAssetGroup - gets a media asset group by owner
   */
  @Action("getAssetGroup")
  @ZodSchema(assetGroupGetSchema)
  async getAssetGroup(params: AssetGroupGetParams): Promise<AssetGroupGetResult> {
    return this.kernel.runScript(AssetGroupGetScript, params);
  }

  /**
   * Action: fileLink - link file to entity
   */
  @Action("fileLink")
  @ZodSchema(fileLinkSchema)
  async fileLink(params: FileLinkParams): Promise<FileLinkResult> {
    return this.kernel.runScript(FileLinkScript, params);
  }

  /** Read-only tenant ownership validation for cross-service references. */
  @Action("validateOwnedFile")
  @ZodSchema(validateOwnedFileSchema)
  async validateOwnedFile(
    params: ValidateOwnedFileParams,
    caller: BrokerCallContext,
  ): Promise<ValidateOwnedFileResult> {
    assertAppFileOwner(caller, params.owner, "media.validateOwnedFile");
    const file = await this.kernel.repository.file.findByOwner(
      params.fileId,
      params.owner.type,
      params.owner.id,
    );
    if (!file) return { valid: false };
    const meta = file.meta as Record<string, unknown> | null;
    const roleValid =
      !params.role ||
      (params.entityRef !== undefined &&
        (await this.kernel.repository.fileBackRef.hasLink({
          fileId: params.fileId,
          role: params.role,
          ...params.entityRef,
        })));
    return {
      valid:
        roleValid &&
        (!params.requiredAccess || meta?.access === params.requiredAccess) &&
        (typeof meta?.expiresAt !== "string" || Date.parse(meta.expiresAt) > Date.now()),
    };
  }

  /** Issue a short-lived URL only for a private file with the exact tenant and entity role. */
  @Action("getPrivateOwnedFileUrl")
  @ZodSchema(
    z.object({
      fileId: z.string().uuid(),
      owner: fileOwnerRefSchema,
      requiredAccess: z.literal("PRIVATE").optional(),
      role: z.string().min(1).max(32),
      entityRef: entityRefSchema,
    }),
  )
  async getPrivateOwnedFileUrl(
    params: Media.GetPrivateOwnedFileUrlParams,
    caller: BrokerCallContext,
  ): Promise<Media.GetPrivateOwnedFileUrlResult> {
    assertAppPrivateRole(caller, params.role, "MEDIA_PRIVATE_FILE_CALLER_FORBIDDEN");
    assertAppFileOwner(caller, params.owner, "media.getPrivateOwnedFileUrl");
    const file = await this.kernel.repository.file.findByOwner(
      params.fileId,
      params.owner.type,
      params.owner.id,
    );
    if (!file || (file.meta as Record<string, unknown> | null)?.access !== "PRIVATE")
      return { url: null };
    if (
      !(await this.kernel.repository.fileBackRef.hasLink({
        fileId: params.fileId,
        role: params.role,
        ...params.entityRef,
      }))
    )
      return { url: null };
    try {
      const delivery = await new CdnDeliveryService(this.kernel.repository).resolve(file);
      return { url: delivery.url };
    } catch {
      return { url: null };
    }
  }

  /** Lets the owning App reuse a generated private document without a public URL. */
  @Action("readPrivateOwnedFile")
  @ZodSchema(
    z.object({
      fileId: z.string().uuid(),
      owner: fileOwnerRefSchema,
      requiredAccess: z.literal("PRIVATE").optional(),
      role: z.string().min(1).max(32),
      entityRef: entityRefSchema,
    }),
  )
  async readPrivateOwnedFile(
    params: Media.ReadPrivateOwnedFileParams,
    caller: BrokerCallContext,
  ): Promise<Media.ReadPrivateOwnedFileResult> {
    assertAppPrivateRole(caller, params.role, "MEDIA_PRIVATE_FILE_CALLER_FORBIDDEN");
    assertAppFileOwner(caller, params.owner, "media.readPrivateOwnedFile");
    const file = await this.kernel.repository.file.findByOwner(
      params.fileId,
      params.owner.type,
      params.owner.id,
    );
    const meta = file?.meta as Record<string, unknown> | null | undefined;
    if (
      !file ||
      meta?.access !== "PRIVATE" ||
      (typeof meta.expiresAt === "string" && Date.parse(meta.expiresAt) <= Date.now()) ||
      file.provider !== "S3"
    )
      return { contentBase64: null };
    if (
      !(await this.kernel.repository.fileBackRef.hasLink({
        fileId: params.fileId,
        role: params.role,
        ...params.entityRef,
      }))
    )
      return { contentBase64: null };
    const s3Object = await this.kernel.repository.s3Object.findByFileId(file.id);
    const bucket = s3Object && (await this.kernel.repository.bucket.findAnyById(s3Object.bucketId));
    if (!s3Object || !bucket) return { contentBase64: null };
    const stream = await getS3Client().getObject(bucket.bucketName, s3Object.objectKey);
    const chunks: Buffer[] = [];
    let size = 0;
    for await (const chunk of stream) {
      size += (chunk as Buffer).length;
      if (size > PRIVATE_READ_LIMIT_BYTES) {
        stream.destroy();
        return { contentBase64: null };
      }
      chunks.push(chunk as Buffer);
    }
    return { contentBase64: Buffer.concat(chunks).toString("base64") };
  }

  @Action("claimPrivateEvidence")
  @ZodSchema(validateOwnedFileSchema.pick({ fileId: true, owner: true }))
  async claimPrivateEvidence(
    params: Media.ClaimPrivateEvidenceParams,
    caller: BrokerCallContext,
  ): Promise<Media.ClaimPrivateEvidenceResult> {
    if (!caller.app) throw new Error("MEDIA_EVIDENCE_CALLER_FORBIDDEN");
    assertAppFileOwner(caller, params.owner, "media.claimPrivateEvidence");
    const app = caller.app;
    // Evidence is linked under the calling App's own namespace and installation.
    const role = `${app.appCode}.evidence`;
    return this.kernel.repository.txManager.run(async () => {
      await this.kernel.repository.file.lockById(params.fileId);
      const file = await this.kernel.repository.file.findByOwner(
        params.fileId,
        params.owner.type,
        params.owner.id,
      );
      if (!file || (file.meta as Record<string, unknown> | null)?.access !== "PRIVATE")
        return { claimed: false };
      const entityRef = { service: "apps", entityType: role, entityId: app.installationId };
      if (
        await this.kernel.repository.fileBackRef.hasLink({
          fileId: params.fileId,
          role,
          ...entityRef,
        })
      )
        return { claimed: true };
      if (await this.kernel.repository.fileBackRef.countByFileId(params.fileId))
        return { claimed: false };
      const linked = await this.kernel.repository.fileBackRef.link({
        fileId: params.fileId,
        ownerType: params.owner.type,
        ownerId: params.owner.id,
        role,
        ...entityRef,
      });
      return { claimed: linked.code === "LINKED" };
    });
  }

  /**
   * Action: fileUnlink - unlink file from entity
   */
  @Action("fileUnlink")
  @ZodSchema(fileUnlinkSchema)
  async fileUnlink(params: FileUnlinkParams): Promise<FileUnlinkResult> {
    return this.kernel.runScript(FileUnlinkScript, params);
  }

  /**
   * Action: fileLinkMany - batch link files to entity
   */
  @Action("fileLinkMany")
  @ZodSchema(fileLinkManySchema)
  async fileLinkMany(params: FileLinkManyParams): Promise<FileLinkManyResult> {
    return this.kernel.runScript(FileLinkManyScript, params);
  }

  /**
   * Action: fileUnlinkMany - batch unlink files from entity
   */
  @Action("fileUnlinkMany")
  @ZodSchema(fileUnlinkManySchema)
  async fileUnlinkMany(params: FileUnlinkManyParams): Promise<FileUnlinkManyResult> {
    return this.kernel.runScript(FileUnlinkManyScript, params);
  }

  /**
   * Action: entityDeleted - unlink all files from entity
   */
  @Action("entityDeleted")
  @ZodSchema(entityDeletedSchema)
  async entityDeleted(params: EntityDeletedParams): Promise<EntityDeletedResult> {
    return this.kernel.runScript(EntityDeletedScript, params);
  }

  /**
   * Action: syncEntityFiles - atomic reset + relink operation.
   * Clears all existing back-refs for entity and links the provided files.
   */
  @Action("syncEntityFiles")
  @ZodSchema(syncEntityFilesSchema)
  async syncEntityFiles(params: SyncEntityFilesParams): Promise<SyncEntityFilesResult> {
    return this.kernel.runScript(SyncEntityFilesScript, params);
  }

  @Action("uploadGeneratedFile")
  @ZodSchema(uploadGeneratedFileSchema)
  async uploadGeneratedFile(
    params: UploadGeneratedFileParams,
    caller: BrokerCallContext,
  ): Promise<UploadGeneratedFileResult> {
    assertAppFileOwner(caller, params.owner, "media.uploadGeneratedFile");
    if (!caller.app) return this.kernel.runScript(UploadGeneratedFileScript, params);
    assertAppPrivateRole(caller, params.role, "MEDIA_APP_ROLE_FORBIDDEN");
    // App artifacts are hidden from the generic Admin file API; a larger limit is a
    // manifest-declared and installation-granted permission.
    return this.kernel.runScript(UploadGeneratedFileScript, {
      ...params,
      appPrivate: true,
      maxBytes: caller.app.grantedScopes.includes(LARGE_GENERATED_FILES_SCOPE)
        ? LARGE_GENERATED_FILE_BYTES
        : undefined,
    });
  }

  @Action("deleteOwnedFiles")
  @ZodSchema(deleteOwnedFilesSchema)
  async deleteOwnedFiles(
    params: DeleteOwnedFilesParams,
    caller: BrokerCallContext,
  ): Promise<DeleteOwnedFilesResult> {
    assertAppFileOwner(caller, params.owner, "media.deleteOwnedFiles");
    return this.kernel.runScript(DeleteOwnedFilesScript, params);
  }

  private assertProjectCaller(context: BrokerCallContext): void {
    if (context.caller.kind !== "action" || context.caller.service !== "project") {
      throw new Error("MEDIA_PROJECT_ASSET_GROUP_CALLER_FORBIDDEN");
    }
  }
}

/** An App may use only private roles in its own `<appCode>.` namespace. */
function assertAppPrivateRole(caller: BrokerCallContext, role: string, code: string): void {
  if (!caller.app || !role.startsWith(`${caller.app.appCode}.`)) throw new Error(code);
}

function assertAppFileOwner(
  caller: BrokerCallContext,
  owner: { type: string; id: string },
  contract: string,
): void {
  if (
    caller.app &&
    (owner.type !== "project" ||
      owner.id !== caller.app.projectId ||
      !caller.app.grantedScopes.includes(contract))
  )
    throw new Error("MEDIA_APP_OWNER_FORBIDDEN");
}
