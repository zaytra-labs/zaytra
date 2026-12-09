import { PreloadNotFoundError, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import { MediaType } from "./MediaType.js";
import { S3DataResolver } from "./S3DataResolver.js";
import { ExternalDataResolver } from "./ExternalDataResolver.js";
import type { File, MediaSource } from "../../repositories/models/index.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { CdnDeliveryService, type ImageTransformOptions } from "../../infrastructure/cdn/index.js";

abstract class FileResolverBase extends MediaType<string, File> {
  protected abstract loadFile(fileId: string): Promise<File | null>;

  async $preload() {
    const file = await this.loadFile(this.$props);

    if (file && (file.meta?.privateEvidence === true || file.meta?.appPrivate === true))
      throw new PreloadNotFoundError("File not found");
    if (!file) {
      throw new PreloadNotFoundError(`File not found: ${this.$props}`);
    }

    return file;
  }

  id() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.File);
  }

  async url(args?: { transform?: ImageTransformOptions | null; country?: string | null }) {
    const file = await this.$data;
    if (file.meta?.privateEvidence === true || file.meta?.appPrivate === true)
      throw new PreloadNotFoundError("File not found");
    const delivery = await new CdnDeliveryService(this.$ctx.kernel.repository).resolve(file, args);
    return delivery.url;
  }

  async originUrl() {
    return this.url();
  }

  async mimeType() {
    return this.$get("mimeType");
  }

  async ext() {
    return this.$get("ext");
  }

  async sizeBytes() {
    const size = await this.$get("sizeBytes");
    return size?.toString() ?? null;
  }

  async originalName() {
    return this.$get("originalName");
  }

  async width() {
    return this.$get("width");
  }

  async height() {
    return this.$get("height");
  }

  async dimensions() {
    const width = await this.$get("width");
    const height = await this.$get("height");
    if (width && height) {
      return { width, height };
    }
    return null;
  }

  async durationMs() {
    return this.$get("durationMs");
  }

  async altText() {
    return this.$get("altText");
  }

  async mediaType() {
    return this.$get("mediaType");
  }

  async previewFile() {
    const previewFileId = await this.$get("previewFileId");
    if (!previewFileId) {
      return null;
    }
    const preview = await this.$ctx.kernel.repository.file.findAccessibleById(previewFileId, {
      projectId: this.$ctx.project.id,
      organizationId: this.$ctx.project.organizationId,
      userId: this.$ctx.user.id,
    });
    return preview ? this.resolvers.file(preview.id) : null;
  }

  async thumbhash() {
    return this.$get("thumbhash");
  }

  async processingStatus() {
    return this.$get("processingStatus");
  }

  async processingError() {
    return this.$get("processingError");
  }

  async processedAt() {
    return this.$get("processedAt");
  }

  async sources() {
    const sources = await this.$ctx.kernel.repository.mediaSource.getByMediaFileId(this.$props);
    return sources.map((source) => this.resolvers.mediaSource(source));
  }

  async sourceUrl() {
    return this.$get("sourceUrl");
  }

  async provider() {
    return this.$get("provider");
  }

  async isProcessed() {
    return this.$get("isProcessed");
  }

  async meta() {
    return this.$get("meta");
  }

  async createdAt() {
    return this.$get("createdAt");
  }

  async updatedAt() {
    return this.$get("updatedAt");
  }

  async deletedAt() {
    return this.$get("deletedAt");
  }

  async deletionState() {
    const state = await this.$ctx.kernel.repository.fileDeletionState.findByFileId(this.$props);
    return state?.deletionState ?? "ACTIVE";
  }

  async deletionErrorCode() {
    const state = await this.$ctx.kernel.repository.fileDeletionState.findByFileId(this.$props);
    return state?.deletionErrorCode ?? null;
  }

  async lastDeletionError() {
    const state = await this.$ctx.kernel.repository.fileDeletionState.findByFileId(this.$props);
    return state?.lastDeletionError ?? null;
  }

  async failedAt() {
    const state = await this.$ctx.kernel.repository.fileDeletionState.findByFileId(this.$props);
    return state?.failedAt ? new Date(state.failedAt) : null;
  }

  /**
   * Resolve S3 data for S3 provider files
   */
  async s3Data() {
    const provider = await this.$get("provider");
    if (provider !== "S3") {
      return null;
    }
    return this.resolvers.s3Data(this.$props);
  }

  /**
   * Resolve external media data for YouTube/Vimeo/URL providers
   */
  async externalData() {
    const provider = await this.$get("provider");
    if (!["YOUTUBE", "VIMEO", "URL"].includes(provider ?? "")) {
      return null;
    }
    return this.resolvers.externalData(this.$props);
  }

  async usage() {
    const deletedAt = await this.$get("deletedAt");
    if (deletedAt) {
      return { totalCount: 0, byEntity: [], fileActive: false };
    }

    const usage = await this.$ctx.loaders.fileUsage.load(this.$props);
    return { ...usage, fileActive: true };
  }
}

/**
 * File resolver - resolves File type
 */
@SubgraphReference()
@TypePolicy<FileResolver>({
  when: (resolver) => resolver.$ctx.hasProject,
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class FileResolver extends FileResolverBase {
  protected loadFile(fileId: string): Promise<File | null> {
    return this.$ctx.loaders.file.load(fileId);
  }
}

@TypePolicy<MediaSourceResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class MediaSourceResolver extends MediaType<MediaSource, MediaSource> {
  async $preload() {
    return this.$props;
  }

  sourceFile() {
    return this.resolvers.file(this.$props.sourceFileId);
  }

  async kind() {
    return this.$get("kind");
  }
  async format() {
    return this.$get("format");
  }
  async sortOrder() {
    return this.$get("sortOrder");
  }
  async createdAt() {
    return this.$get("createdAt");
  }
}

export class FileAnyResolver extends FileResolverBase {
  protected loadFile(fileId: string): Promise<File | null> {
    return this.$ctx.kernel.repository.file.findAccessibleById(
      fileId,
      {
        projectId: this.$ctx.hasProject ? this.$ctx.project.id : "",
        organizationId: this.$ctx.hasProject ? this.$ctx.project.organizationId : null,
        userId: this.$ctx.user.id,
      },
      true,
    );
  }
}
