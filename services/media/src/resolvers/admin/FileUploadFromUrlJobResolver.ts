import { TypePolicy } from "@zaytra/graphql-resolver";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { UrlUploadJob } from "../../repositories/UrlUploadJobRepository.js";
import { MediaType } from "./MediaType.js";

@TypePolicy<FileUploadFromUrlJobResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (r) => r.$ctx.project.organizationId,
  domain: (r) => `project:${r.$ctx.project.id}`,
})
export class FileUploadFromUrlJobResolver extends MediaType<UrlUploadJob> {
  id() {
    return encodeGlobalIdByType(this.$props.id, GlobalIdEntity.FileUploadFromUrlJob);
  }
  status() {
    return this.$props.status;
  }
  createdAt() {
    return this.$props.created_at;
  }
  finishedAt() {
    return this.$props.finished_at;
  }
  totalCount() {
    return this.$props.items.length;
  }
  completedCount() {
    return this.$props.items.filter((i) => i.status === "SUCCEEDED" || i.status === "FAILED")
      .length;
  }
  succeededCount() {
    return this.$props.items.filter((i) => i.status === "SUCCEEDED").length;
  }
  failedCount() {
    return this.$props.items.filter((i) => i.status === "FAILED").length;
  }
  items() {
    return this.$props.items.map((item) => ({
      position: item.position,
      sourceUrl: item.source_url,
      status: item.status,
      file: item.file_id ? this.resolvers.file(item.file_id) : null,
      userErrors: item.error_code
        ? [
            {
              code: item.error_code,
              message: "Failed to upload the image",
              field: ["urls", String(item.position)],
            },
          ]
        : [],
    }));
  }
}
