import type { AuditCommentRecord } from "../../repositories/models/index.js";
import {
  encodeAuditActorId,
  encodeAuditCommentId,
  encodeAuditIdentity,
} from "../../repositories/global-id-where-mappers.js";

export function mapAuditComment(comment: AuditCommentRecord) {
  return {
    id: encodeAuditCommentId(comment.id),
    entity: {
      type: comment.entityType,
      id: encodeAuditIdentity(comment.entityType, comment.entityId),
    },
    author: {
      type: "USER" as const,
      id: encodeAuditActorId("USER", comment.authorUserId),
      user: {
        __typename: "User" as const,
        id: encodeAuditActorId("USER", comment.authorUserId),
      },
    },
    message: comment.message,
    createdAt: comment.createdAt,
  };
}
