import { MediaType } from "./MediaType.js";
import { FileResolver } from "./FileResolver.js";
import { FileConnectionResolver } from "./connection/index.js";
import type { FileRelayInput } from "../../repositories/FileRepository.js";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { TypePolicy } from "@zaytra/graphql-resolver";
import { MediaSettingsResolver } from "./MediaSettingsResolver.js";
import { CdnDeliveryPreviewResolver } from "./CdnDeliveryPreviewResolver.js";
import {
  cdnAdapterRegistry,
  CdnDeliveryService,
  type ImageTransformOptions,
} from "../../infrastructure/cdn/index.js";

/**
 * MediaQuery namespace resolver.
 * Handles all media query operations.
 * Project context is determined from x-project-name header.
 */
@TypePolicy<MediaQueryResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class MediaQueryResolver extends MediaType<Record<string, never>> {
  async fileUploadFromUrlJob({ id }: { id: string }) {
    let jobId: string;
    try {
      jobId = decodeGlobalIdByType(id, GlobalIdEntity.FileUploadFromUrlJob);
    } catch {
      return null;
    }
    const job = await this.$ctx.kernel.repository.urlUploadJob.read(
      {
        projectId: this.$ctx.project.id,
        organizationId: this.$ctx.project.organizationId,
      },
      jobId,
    );
    return job ? this.resolvers.fileUploadFromUrlJob(job) : null;
  }
  async mediaSettings() {
    const assetGroup = await this.$ctx.kernel.repository.assetGroup.findByOwner(
      "project",
      this.$ctx.project.id,
    );
    return assetGroup ? this.resolvers.mediaSettings(assetGroup.id) : null;
  }

  async cdnDeliveryPreview({
    fileId,
    configurationId,
    country,
    transform,
  }: {
    fileId: string;
    configurationId?: string | null;
    country?: string | null;
    transform?: ImageTransformOptions | null;
  }) {
    let decodedFileId: string;
    let decodedConfigurationId: string | null = null;
    try {
      decodedFileId = decodeGlobalIdByType(fileId, GlobalIdEntity.File);
      decodedConfigurationId = configurationId
        ? decodeGlobalIdByType(configurationId, GlobalIdEntity.CdnConfiguration)
        : null;
    } catch {
      return this.resolvers.cdnDeliveryPreview({
        url: "",
        originUrl: "",
        configuration: null,
        routingRule: null,
        fallback: true,
        userErrors: [{ code: "INVALID_ID", message: "Invalid file or CDN configuration ID" }],
      });
    }

    const file = await this.$ctx.kernel.repository.file.findByOwner(
      decodedFileId,
      "project",
      this.$ctx.project.id,
    );
    if (!file || file.meta?.privateEvidence === true || file.meta?.appPrivate === true) {
      return this.resolvers.cdnDeliveryPreview({
        url: "",
        originUrl: "",
        configuration: null,
        routingRule: null,
        fallback: true,
        userErrors: [{ field: ["fileId"], code: "NOT_FOUND", message: "File not found" }],
      });
    }

    const result = await new CdnDeliveryService(this.$ctx.kernel.repository).resolve(file, {
      configurationId: decodedConfigurationId,
      country,
      transform,
    });
    return this.resolvers.cdnDeliveryPreview(result);
  }

  cdnAdapterCapabilities() {
    return {
      transformStrategies: cdnAdapterRegistry.listTransformKeys(),
      signingModes: cdnAdapterRegistry.listSigningKeys(),
    };
  }

  /**
   * Get a single file by Global ID or raw UUID.
   */
  async file({ id }: { id: string }) {
    // Decode fileId (File GID) to fileId
    let fileId: string;
    try {
      fileId = decodeGlobalIdByType(id, GlobalIdEntity.File);
    } catch {
      return null;
    }

    const file = await this.$ctx.loaders.file.load(fileId);
    if (!file || file.meta?.privateEvidence === true || file.meta?.appPrivate === true) return null;
    return this.resolvers.file(fileId);
  }

  /**
   * Get files with Relay-style pagination.
   * Uses project.id from context as ownerId.
   */
  files(args: Omit<FileRelayInput, "ownerId">) {
    // Get project ID from context (determined by x-project-name header)
    const ownerId = this.$ctx.project.id;

    return this.resolvers.fileConnection({
      ...args,
      ownerId,
    });
  }
}
