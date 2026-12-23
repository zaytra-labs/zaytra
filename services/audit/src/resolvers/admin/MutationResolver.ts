import { TypePolicy } from "@zaytra/graphql-resolver";
import { createComment } from "../../comments/CreateComment.js";
import type { AuditCommentCreateInput } from "../../api/graphql-admin/generated/types.js";
import { AuditType } from "./AuditType.js";

@TypePolicy<AuditMutationResolver>({
  resource: "project.comments",
  action: "write",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AuditMutationResolver extends AuditType<Record<string, never>> {
  async auditCommentCreate(args: { input: AuditCommentCreateInput }) {
    if (
      !(await this.authProvider.authorize({
        resource: "project.audit",
        action: "read",
        organizationId: this.$ctx.project.organizationId,
        domain: `project:${this.$ctx.project.id}`,
      }))
    ) {
      return {
        comment: null,
        userErrors: [
          { code: "FORBIDDEN", message: "Audit read permission is required", field: null },
        ],
      };
    }
    const result = await createComment(this.$ctx, args.input);
    if (!result.comment) {
      return result;
    }
    const { comment } = result;
    this.$ctx.loaders.auditComment.clear(comment.id).prime(comment.id, comment);
    return { comment: this.resolvers.auditComment(comment.id), userErrors: [] };
  }
}
