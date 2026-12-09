import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { mapAuditComment } from "./AuditCommentMapper.js";
import { AuditType } from "./AuditType.js";

type AuditCommentData = ReturnType<typeof mapAuditComment>;

@TypePolicy<AuditCommentResolver>({
  resource: "project.audit",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AuditCommentResolver extends AuditType<string, AuditCommentData> {
  readonly __typename = "AuditComment" as const;

  async $preload(): Promise<AuditCommentData> {
    const comment = await this.$ctx.loaders.auditComment.load(this.$props);
    if (!comment) {
      throw new PreloadNotFoundError(`Audit comment with ID ${this.$props} was not found`);
    }
    return mapAuditComment(comment);
  }

  id() {
    return this.$get("id");
  }

  entity() {
    return this.$get("entity");
  }

  author() {
    return this.$get("author");
  }

  message() {
    return this.$get("message");
  }

  createdAt() {
    return this.$get("createdAt");
  }
}
