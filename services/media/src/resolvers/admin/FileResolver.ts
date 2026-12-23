import { GraphQLError } from "graphql";
import { PreloadNotFoundError, SubgraphReference, TypePolicy } from "@zaytra/graphql-resolver";
import { MediaType } from "./MediaType.js";
import type { File, MediaSource } from "../../repositories/models/index.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { CdnDeliveryService, type ImageTransformOptions } from "../../infrastructure/cdn/index.js";

abstract class FileResolverBase<T extends string | File = string> extends MediaType<T, File> {
  protected abstract loadFile(fileId: T): Promise<File | null>;
  protected get fileId() {
    return typeof this.$props === "string" ? this.$props : this.$props.id;
  }

  async $preload() {
    const file = await this.loadFile(this.$props);

    if (file && file.access !== "PUBLIC") {
      throw new PreloadNotFoundError("File not found");
    }
    if (!file) {
      throw new PreloadNotFoundError(`File not found: ${this.$props}`);
    }

    return file;
  }

  id() {
    return encodeGlobalIdByType(this.fileId, GlobalIdEntity.File);
  }

  private async resolveDelivery(args?: {
    transform?: ImageTransformOptions | null;
    country?: string | null;
  }) {
    const file = await this.$data;
    const loaders = this.$ctx.loaders;
    const object = file.provider === "S3" ? await loaders.s3Object.load(file.id) : null;
    const profiles = object
      ? await loaders.delivery.load(file.assetGroupId)
      : { rules: [], configurations: [] };
    return new CdnDeliveryService().resolve(
      file,
      { ...profiles, objectPath: object?.objectKey },
      args,
    );
  }

  async url(args?: { transform?: ImageTransformOptions | null; country?: string | null }) {
    return (await this.resolveDelivery(args)).url;
  }

  async originUrl() {
    return (await this.resolveDelivery()).originUrl;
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
    const preview = await this.$ctx.loaders.file.load(previewFileId);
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
    const sources = await this.$ctx.loaders.sources.load(this.fileId);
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
    const state = await this.$ctx.loaders.state.load(this.fileId);
    if (!state) {
      throw new Error("MEDIA_MISSING_LIFECYCLE");
    }
    return state.deletionState;
  }

  async deletionErrorCode() {
    const state = await this.$ctx.loaders.state.load(this.fileId);
    return state?.deletionErrorCode ?? null;
  }

  async lastDeletionError() {
    const state = await this.$ctx.loaders.state.load(this.fileId);
    return state?.lastDeletionError ?? null;
  }

  async failedAt() {
    const state = await this.$ctx.loaders.state.load(this.fileId);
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
    return this.resolvers.s3Data(this.fileId);
  }

  /**
   * Resolve external media data for YouTube/Vimeo/URL providers
   */
  async externalData() {
    const provider = await this.$get("provider");
    if (!["YOUTUBE", "VIMEO", "URL"].includes(provider ?? "")) {
      return null;
    }
    return this.resolvers.externalData(this.fileId);
  }

  async usage() {
    const deletedAt = await this.$get("deletedAt");
    if (deletedAt) {
      return { totalCount: 0, byEntity: [], fileActive: false };
    }

    const usage = await this.$ctx.loaders.fileUsage.load(this.fileId);
    return { ...usage, fileActive: true };
  }
}

/** Only constructed from the authorized parent's same-group source join. */
export class PreparedFileResolver extends FileResolverBase<File> {
  protected async loadFile(file: File) {
    return file;
  }
}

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
export class MediaSourceResolver extends MediaType<
  MediaSource & { preparedFile?: File | null },
  MediaSource
> {
  async $preload() {
    return this.$props;
  }

  sourceFile() {
    if (this.$props.preparedFile === null) {
      throw new GraphQLError("The source file of this media is unavailable", {
        extensions: { code: "MEDIA_SOURCE_INTEGRITY" },
      });
    }
    return this.$props.preparedFile
      ? this.resolvers.preparedFile(this.$props.preparedFile)
      : this.resolvers.file(this.$props.sourceFileId);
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
    return this.$ctx.loaders.fileAny.load(fileId);
  }
}
