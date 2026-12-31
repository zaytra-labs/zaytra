import { fromEpochMilliseconds } from "@zaytra/drizzle-query";
import { Inject, Injectable } from "@nestjs/common";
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
import { CdnDeliveryService } from "../infrastructure/cdn/index.js";
import { installMediaPolicy } from "../repositories/StorageCapacity.js";
import { OwnerClosure } from "../lifecycle/OwnerClosure.js";
import type { File } from "../repositories/models/index.js";
import { AssetGroupCreateScript } from "../scripts/assetGroup/AssetGroupCreateScript.js";

import { AssetGroupGetScript } from "../scripts/assetGroup/AssetGroupGetScript.js";
import {
  assetGroupCreateSchema,
  type AssetGroupCreateParams,
  type AssetGroupCreateResult,
} from "../scripts/assetGroup/dto/AssetGroupCreateDto.js";
import {
  assetGroupDeleteSchema,
  type AssetGroupDeleteParams,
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

const provisionId = z.string().min(1).optional();
const projectAssetGroupCommandSchema = z.object({
  provisionId,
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
const logoFields = { organizationId: z.uuid(), fileId: z.uuid(), attachmentId: z.string().min(1) };

@Injectable()
export class MediaBrokerActions extends BrokerActions {
  constructor(
    @InjectBroker("media") broker: ServiceBroker,
    @Inject(Kernel) private readonly kernel: Kernel,
  ) {
    super(broker);
  }

  @Action("installPolicy", {
    allowCaller: (ctx) =>
      !ctx.app &&
      !ctx.eventHandler &&
      !ctx.adminContext &&
      ctx.caller.kind === "action" &&
      ctx.caller.service === "operations",
  })
  async installPolicy(input: import("@zaytra/service-config").Snapshot, ctx: BrokerCallContext) {
    if (
      ctx.caller.service !== "operations" ||
      ctx.caller.kind !== "action" ||
      ctx.app ||
      ctx.adminContext ||
      ctx.eventHandler
    ) {
      throw Error("FORBIDDEN");
    }
    const tx = this.kernel.repository.txManager;
    return tx.run(() => installMediaPolicy(tx.getConnection(), input));
  }

  @Action("storageHealth", {
    readOnly: true,
    allowCaller: (ctx) =>
      !ctx.app &&
      !ctx.eventHandler &&
      !ctx.adminContext &&
      ctx.caller.kind === "action" &&
      ctx.caller.service === "workflow-control",
  })
  async storageHealth() {
    try {
      return await this.kernel.storage.storageHealth();
    } catch {
      return false;
    }
  }

  /**
   * Action: createAssetGroup - creates a media asset group for an owner entity
   */
  @Action("createAssetGroup")
  @ZodSchema(assetGroupCreateSchema.extend({ provisionId }))
  async createAssetGroup(
    params: AssetGroupCreateParams & { provisionId?: string },
    context: BrokerCallContext,
  ): Promise<Media.CreateAssetGroupResult> {
    this.assertProjectCaller(context);
    if (params.ownerType === "project") {
      throw new Error("USE_PROJECT_PROVISIONING");
    }
    if (params.provisionId) {
      this.assertProjectCaller(context, "MEDIA_PROVISION_CALLER_FORBIDDEN");
      return this.provision(params.ownerType, params.ownerId, params.provisionId);
    }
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
  @ZodSchema(assetGroupDeleteSchema.extend({ provisionId }))
  async deleteAssetGroup(
    params: AssetGroupDeleteParams & { provisionId?: string },
    context: BrokerCallContext,
  ): Promise<Media.DeleteAssetGroupResult> {
    this.assertProjectCaller(context);
    return this.closeProvision(params.ownerType, params.ownerId, params.provisionId);
  }

  /** Project-owned provisioning boundary with explicit tenant and actor context. */
  @Action("provisionProjectAssetGroup")
  @ZodSchema(projectAssetGroupCommandSchema)
  async provisionProjectAssetGroup(
    params: Media.ProvisionProjectAssetGroupParams,
    context: BrokerCallContext,
  ): Promise<Media.ProvisionProjectAssetGroupResult> {
    this.assertProjectCaller(context);
    if (params.provisionId) {
      return this.provision("project", params.projectId, params.provisionId, params.organizationId);
    }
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
    return this.closeProvision("project", params.projectId, params.provisionId);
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
  @Action("closeLogoOwner")
  @ZodSchema(z.object({ organizationId: z.uuid() }))
  async closeLogoOwner(params: { organizationId: string }, context: BrokerCallContext) {
    this.assertProjectCaller(context, "MEDIA_LOGO_CALLER_FORBIDDEN");
    await this.kernel.repository.txManager.run(() =>
      this.kernel.repository.fileBackRef.closeLogoOwner(params.organizationId),
    );
    return { closed: true };
  }

  @Action("logoAttachment")
  @ZodSchema(
    z.discriminatedUnion("operation", [
      z.strictObject({ ...logoFields, operation: z.literal("prepare") }),
      z.strictObject({ ...logoFields, operation: z.literal("inspect") }),
      z.strictObject({
        ...logoFields,
        operation: z.literal("release"),
        fenceIfAbsent: z.boolean(),
        effectId: z.string().min(1),
      }),
    ]),
  )
  async logoAttachment(
    params: Media.LogoAttachmentParams,
    context: BrokerCallContext,
  ): Promise<Media.LogoAttachmentResult> {
    this.assertProjectCaller(context, "MEDIA_LOGO_CALLER_FORBIDDEN");
    return this.kernel.repository.txManager.run(() =>
      this.kernel.repository.fileBackRef.logoAttachment(params),
    );
  }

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
    if (!file) {
      return { valid: false };
    }
    if (file.access === "PRIVATE" && !ownsPrivate(file, caller)) {
      return { valid: false };
    }
    if (caller.app && params.role && !params.role.startsWith(caller.app.appCode + ".")) {
      return { valid: false };
    }
    const roleValid =
      !params.role ||
      (params.entityRef !== undefined &&
        (await this.kernel.repository.fileBackRef.hasLink({
          fileId: params.fileId,
          role: params.role,
          ...params.entityRef,
        })));
    return {
      valid: roleValid && (!params.requiredAccess || file.access === params.requiredAccess),
    };
  }

  /** Issue a short-lived URL only for a private file with the exact tenant and entity role. */
  @Action("getPrivateOwnedFileUrl")
  @ZodSchema(
    z.object({
      fileId: z.string().uuid(),
      owner: fileOwnerRefSchema,
      requiredAccess: z.literal("PRIVATE").optional(),
      role: z.string().min(1).max(128),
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
    if (!file || !ownsPrivate(file, caller)) {
      return { url: null };
    }
    if (
      !(await this.kernel.repository.fileBackRef.hasLink({
        fileId: params.fileId,
        role: params.role,
        ...params.entityRef,
      }))
    ) {
      return { url: null };
    }
    try {
      const object = await this.kernel.repository.s3Object.findByFileId(file.id);
      const bucket = object && (await this.kernel.repository.bucket.findAnyById(object.bucketId));
      if (!object || !bucket) {
        return { url: null };
      }
      const { url } = await new CdnDeliveryService().resolve(file, {
        rules: [],
        configurations: [],
        sign: (ttl) => this.kernel.storage.sign(bucket.bucketName, object.objectKey, ttl),
      });
      return { url };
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
      role: z.string().min(1).max(128),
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
    if (!file || !ownsPrivate(file, caller) || file.sizeBytes > PRIVATE_READ_LIMIT_BYTES) {
      return { contentBase64: null };
    }
    if (
      !(await this.kernel.repository.fileBackRef.hasLink({
        fileId: params.fileId,
        role: params.role,
        ...params.entityRef,
      }))
    ) {
      return { contentBase64: null };
    }
    const s3Object = await this.kernel.repository.s3Object.findByFileId(file.id);
    const bucket = s3Object && (await this.kernel.repository.bucket.findAnyById(s3Object.bucketId));
    if (!s3Object || !bucket) {
      return { contentBase64: null };
    }
    const stream = await this.kernel.storage.getObject(bucket.bucketName, s3Object.objectKey);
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
    if (!caller.app) {
      throw new Error("MEDIA_EVIDENCE_CALLER_FORBIDDEN");
    }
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
      if (!file || !file.evidence || !ownsPrivate(file, caller)) {
        return { claimed: false };
      }
      const entityRef = { service: "apps", entityType: role, entityId: app.installationId };
      if (
        await this.kernel.repository.fileBackRef.hasLink({
          fileId: params.fileId,
          role,
          ...entityRef,
        })
      ) {
        return { claimed: true };
      }
      if (
        file.createdAt <= fromEpochMilliseconds(Date.now() - 24 * 3600_000) ||
        (await this.kernel.repository.fileBackRef.countByFileId(params.fileId))
      ) {
        return { claimed: false };
      }
      const linked = await this.kernel.repository.fileBackRef.linkPrivate({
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
    if (!caller.app) {
      return this.kernel.runScript(UploadGeneratedFileScript, {
        ...params,
        privateOwner: privateOwner(caller),
        organizationId: undefined,
        maxBytes: undefined,
      });
    }
    assertAppPrivateRole(caller, params.role, "MEDIA_APP_ROLE_FORBIDDEN");
    const evidence = params.role === caller.app.appCode + ".evidence";
    if (
      evidence &&
      (params.entityRef.service !== "apps" ||
        params.entityRef.entityType !== params.role ||
        params.entityRef.entityId !== caller.app.installationId ||
        !caller.app.grantedScopes.includes("media.claimPrivateEvidence"))
    ) {
      throw new Error("MEDIA_EVIDENCE_CALLER_FORBIDDEN");
    }
    // App artifacts are hidden from the generic Admin file API; a larger limit is a
    // manifest-declared and installation-granted permission.
    return this.kernel.runScript(UploadGeneratedFileScript, {
      ...params,
      privateOwner: privateOwner(caller),
      organizationId: caller.app.organizationId,
      evidence,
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
    return this.kernel.runScript(DeleteOwnedFilesScript, {
      ...params,
      privateOwner: privateOwner(caller),
      organizationId: caller.app?.organizationId,
    });
  }

  private async provision(
    type: AssetGroupCreateParams["ownerType"],
    id: string,
    key: string,
    organizationId?: string,
  ) {
    const group = await this.kernel.repository.txManager.run(() =>
      this.kernel.repository.assetGroup.provision(type, id, key, organizationId),
    );
    if (!group) {
      throw new Error("MEDIA_PROVISION_MISSING");
    }
    return {
      assetGroup: { id: group.id, ownerId: group.ownerId, ownerType: group.ownerType },
      userErrors: [],
    };
  }
  private async closeProvision(
    type: AssetGroupDeleteParams["ownerType"],
    id: string,
    key?: string,
  ) {
    const deletedAssetGroupId = await this.kernel.repository.txManager.run(() =>
      this.kernel.repository.assetGroup.closeProvision(type, id, key),
    );
    if (
      deletedAssetGroupId &&
      !(await new OwnerClosure(this.kernel, this.broker).drain(deletedAssetGroupId))
    ) {
      return {
        deletedAssetGroupId: null,
        userErrors: [
          { field: ["ownerId"], code: "MEDIA_CLOSING", message: "Media cleanup in progress" },
        ],
      };
    }
    return { deletedAssetGroupId, userErrors: [] };
  }

  private assertProjectCaller(
    context: BrokerCallContext,
    code = "MEDIA_PROJECT_ASSET_GROUP_CALLER_FORBIDDEN",
  ): void {
    if (context.caller.kind !== "action" || context.caller.service !== "iam") {
      throw new Error(code);
    }
  }
}

/** An App may use only private roles in its own `<appCode>.` namespace. */
function assertAppPrivateRole(caller: BrokerCallContext, role: string, code: string): void {
  if (!caller.app || !role.startsWith(`${caller.app.appCode}.`)) {
    throw new Error(code);
  }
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
  ) {
    throw new Error("MEDIA_APP_OWNER_FORBIDDEN");
  }
}

function privateOwner(context: BrokerCallContext) {
  if (context.app) {
    return JSON.stringify([
      "app",
      context.app.organizationId,
      context.app.projectId,
      context.app.appCode,
      context.app.installationId,
    ]);
  }
  if (!context.caller.service) {
    throw new Error("MEDIA_PRIVATE_FILE_CALLER_FORBIDDEN");
  }
  return JSON.stringify(["service", context.caller.service]);
}
function ownsPrivate(file: File, context: BrokerCallContext) {
  return (
    file.access === "PRIVATE" &&
    file.provider === "S3" &&
    file.privateOwner === privateOwner(context) &&
    (!file.expiresAt || file.expiresAt > fromEpochMilliseconds(Date.now()))
  );
}
