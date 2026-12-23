import { MediaType } from "./MediaType.js";
import type { FileRelayInput } from "../../repositories/FileRepository.js";
import { GraphQLError } from "graphql";
import { z } from "zod";
import { parseGlobalId, decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { TypePolicy } from "@zaytra/graphql-resolver";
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
  async file({ id }: { id: string }) {
    let fileId: string;
    try {
      const key = parseGlobalId(id);
      if (key.typeName !== GlobalIdEntity.File) {
        throw new Error("Type mismatch");
      }
      fileId = z.uuid().parse(key.id);
    } catch {
      throw new GraphQLError("Invalid File ID", { extensions: { code: "BAD_USER_INPUT" } });
    }
    const file = await this.$ctx.loaders.projectFile.load(fileId);
    if (!file || file.access !== "PUBLIC") {
      return null;
    }
    this.$ctx.loaders.file.prime(fileId, file);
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
      ownerType: "project",
      organizationId: this.$ctx.project.organizationId,
    });
  }
}
