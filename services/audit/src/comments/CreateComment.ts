import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { z } from "zod";
import type { ServiceContext } from "../context/types.js";
import { AuditCommentIdempotencyConflictError } from "../repositories/index.js";
import { decodeAuditIdentity } from "../repositories/global-id-where-mappers.js";

export async function validTarget(
  ctx: ServiceContext,
  entity: ReturnType<typeof decodeAuditIdentity>,
) {
  const { id: projectId, organizationId } = ctx.project;
  const broker = ctx.kernel.getServices().broker;
  if (!z.uuid().safeParse(entity.id).success) {
    return false;
  }
  switch (entity.type) {
    case GlobalIdEntity.Project:
      return entity.id === projectId;
    case GlobalIdEntity.File:
      return (
        await broker.call<{ valid: boolean }>("media.validateOwnedFile", {
          fileId: entity.id,
          owner: { type: "project", id: projectId },
        })
      ).valid;
    case GlobalIdEntity.AppInstallation:
      return (
        await broker.call<{ valid: boolean }>("apps.auditCommentTarget", {
          id: entity.id,
          organizationId,
          projectId,
        })
      ).valid;
    default:
      return false;
  }
}

export async function createComment(
  ctx: ServiceContext,
  input: { entityId: string; message: string; clientMutationId: string },
) {
  const clientMutationId = input.clientMutationId.trim();
  if (!clientMutationId || clientMutationId.length > 128) {
    return commentError("INVALID_KEY", "Provide a mutation ID of 1 to 128 characters", [
      "input",
      "clientMutationId",
    ]);
  }
  let entity: ReturnType<typeof decodeAuditIdentity>;
  try {
    entity = decodeAuditIdentity(input.entityId);
  } catch {
    return commentError("INVALID_ID", "Invalid entity ID", ["input", "entityId"]);
  }

  const message = input.message.trim();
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
    const data = {
      organizationId: ctx.project.organizationId,
      projectId: ctx.project.id,
      entityType: entity.type,
      entityId: entity.id,
      authorUserId: ctx.user.id,
      message,
      clientMutationId,
    };
    const comments = ctx.kernel.repository.comments;
    const previous = await comments.findReplay(data);
    if (!previous && !(await validTarget(ctx, entity))) {
      return commentError("INVALID_TARGET", "Target is unavailable in this project", [
        "input",
        "entityId",
      ]);
    }
    return { comment: previous ?? (await comments.create(data)), userErrors: [] };
  } catch (error) {
    if (error instanceof AuditCommentIdempotencyConflictError) {
      return commentError(
        "IDEMPOTENCY_CONFLICT",
        "The idempotency key was already used for another comment",
        ["input", "clientMutationId"],
      );
    }
    throw error;
  }
}

function commentError(code: string, message: string, field: string[] | null) {
  return { comment: null, userErrors: [{ code, message, field }] };
}
