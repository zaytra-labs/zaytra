import { ApolloMutation, TypePolicy } from "@zaytra/graphql-resolver";
import { AuditCommentIdempotencyConflictError } from "../../repositories/index.js";
import { decodeAuditIdentity } from "../../repositories/global-id-where-mappers.js";
import type { AuditCommentCreateInput } from "../../api/graphql-admin/generated/types.js";
import { AuditType } from "./AuditType.js";

@ApolloMutation
export class MutationResolver extends AuditType<Record<string, never>> {
  auditMutation() {
    return this.resolvers.auditMutation({});
  }
}

@TypePolicy<AuditMutationResolver>({
  resource: "project.audit",
  action: "write",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
})
export class AuditMutationResolver extends AuditType<Record<string, never>> {
  async commentCreate(args: { input: AuditCommentCreateInput }) {
    let entity: ReturnType<typeof decodeAuditIdentity>;
    try {
      entity = decodeAuditIdentity(args.input.entityId);
    } catch {
      return commentError("INVALID_ID", "Invalid entity ID", ["input", "entityId"]);
    }

    const message = args.input.message.trim();
    if (message.length === 0) {
      return commentError("COMMENT_EMPTY", "Comment message cannot be empty", ["input", "message"]);
    }
    if (message.length > 5000) {
      return commentError("COMMENT_TOO_LONG", "Comment message cannot exceed 5000 characters", [
        "input",
        "message",
      ]);
    }

    try {
      const comment = await this.$ctx.kernel.repository.comments.create({
        organizationId: this.$ctx.project.organizationId,
        projectId: this.$ctx.project.id,
        entityType: entity.type,
        entityId: entity.id,
        authorUserId: this.$ctx.user.id,
        message,
        requestId: this.$ctx.requestId,
      });
      this.$ctx.loaders.auditComment.clear(comment.id).prime(comment.id, comment);
      return { comment: this.resolvers.auditComment(comment.id), userErrors: [] };
    } catch (error) {
      if (error instanceof AuditCommentIdempotencyConflictError) {
        return commentError(
          "IDEMPOTENCY_CONFLICT",
          "The idempotency key was already used for another comment",
          null,
        );
      }
      throw error;
    }
  }
}

function commentError(code: string, message: string, field: string[] | null) {
  return { comment: null, userErrors: [{ code, message, field }] };
}
