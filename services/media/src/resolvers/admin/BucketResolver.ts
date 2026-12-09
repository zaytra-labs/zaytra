import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { MediaType } from "./MediaType.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { Bucket } from "../../repositories/models/index.js";

/**
 * Bucket resolver - resolves Bucket type
 */
@TypePolicy<BucketResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class BucketResolver extends MediaType<string, Bucket> {
  async $preload() {
    const bucket = await this.$ctx.kernel.repository.bucket.findAccessibleById(this.$props, {
      projectId: this.$ctx.project.id,
      organizationId: this.$ctx.project.organizationId,
      userId: this.$ctx.user.id,
    });
    if (!bucket) {
      throw new PreloadNotFoundError(`Bucket not found: ${this.$props}`);
    }
    return bucket;
  }

  id() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.Bucket);
  }

  async bucketName() {
    return this.$get("bucketName");
  }

  async region() {
    return this.$get("region");
  }

  async status() {
    return this.$get("status");
  }

  async priority() {
    return this.$get("priority");
  }

  async endpointUrl() {
    return this.$get("endpointUrl");
  }

  async createdAt() {
    return this.$get("createdAt");
  }

  async updatedAt() {
    return this.$get("updatedAt");
  }
}
