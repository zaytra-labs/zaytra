import { randomUUID } from "node:crypto";
import { platformUserId } from "../../auth/platformUserId.js";
import { operatorHold } from "../../services/lifecycle/holdAuthority.js";
import { GlobalIdEntity, encodeGlobalIdByType } from "@zaytra/graphql-global-id";
import { z } from "zod";
import type { WorkflowAuthorizationContext } from "@zaytra/service-runtime";
import type { Kernel } from "../../kernel/Kernel.js";
import { organizationGlobalId } from "../../resolvers/admin/organizationGlobalId.js";
import { submitLifecycle } from "../../services/lifecycle/commands.js";
import {
  capability,
  reason,
  resourceId,
  stateQuery,
  type Change,
} from "../../services/lifecycle/contracts.js";
import { organizationStates, projectStates } from "../../repositories/lifecycle/states.js";
import { authorize } from "../../repositories/user/operatorAccess.js";

interface Context {
  kernel: Kernel;
  auth: Extract<WorkflowAuthorizationContext, { kind: "operator" }>;
  profile: { epoch: number; role: string; capabilities: readonly string[] };
}
export class AdmissionDenied extends Error {
  constructor(
    readonly target: string,
    readonly operation: string,
  ) {
    super("OPERATOR_ACCESS_DENIED");
  }
}

function id(
  raw: string,
  type: GlobalIdEntity.Organization | GlobalIdEntity.Project | "DeletionRequest",
) {
  return resourceId.parse(organizationGlobalId(raw, type));
}
function list(projects: boolean) {
  return async (
    _: unknown,
    args: { organizationId?: string; cursor?: string; limit?: number },
    ctx: Context,
  ) => {
    if (!ctx.profile.capabilities.includes("directory:read")) {
      throw new AdmissionDenied("tenant-lifecycle", "read");
    }
    const type = projects ? GlobalIdEntity.Project : GlobalIdEntity.Organization;
    const input = stateQuery.parse({
      organizationId:
        args.organizationId == null
          ? undefined
          : id(args.organizationId, GlobalIdEntity.Organization),
      cursor: args.cursor == null ? undefined : id(args.cursor, type),
      limit: args.limit ?? undefined,
    });
    await ctx.kernel.recordPlatformAction({
      actionId: randomUUID(),
      actorId: ctx.auth.subject,
      role: ctx.profile.role,
      roleEpoch: ctx.profile.epoch,
      action: "organizations.list",
      target: "organization-directory",
      result: "ALLOWED",
      reason: projects ? "Review project lifecycle" : "Review organization lifecycle",
    });
    const tx = ctx.kernel.repository.txManager;
    return tx.run(async () => {
      const db = tx.getConnection();
      try {
        await authorize(db, ctx.auth, "directory:read");
      } catch (error) {
        if (error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED") {
          throw new AdmissionDenied("tenant-lifecycle", "read");
        }
        throw error;
      }
      const page = await (projects ? projectStates : organizationStates)(db, input);
      return {
        nextCursor: page.nextCursor ? encodeGlobalIdByType(page.nextCursor, type) : null,
        items: page.items.map((row) => ({
          ...row,
          organizationId: encodeGlobalIdByType(row.organizationId, GlobalIdEntity.Organization),
          ownerUserId:
            "ownerUserId" in row && row.ownerUserId ? platformUserId(row.ownerUserId) : null,
          projectId:
            "projectId" in row && typeof row.projectId === "string"
              ? encodeGlobalIdByType(row.projectId, GlobalIdEntity.Project)
              : null,
          deletionRequest: row.deletionRequest && {
            ...row.deletionRequest,
            requestId: encodeGlobalIdByType(row.deletionRequest.requestId!, "DeletionRequest"),
          },
        })),
      };
    });
  };
}

function mutation(kind: Change["kind"]) {
  return async (_: unknown, args: Record<string, string>, ctx: Context) => {
    const required =
      kind === "restore" || kind === "delete" ? (`organizations:${kind}` as const) : "holds:manage";
    if (!ctx.profile.capabilities.includes(required)) {
      throw new AdmissionDenied("tenant-lifecycle", kind);
    }
    const target = {
      organizationId: id(args.organizationId, GlobalIdEntity.Organization),
      ...(args.projectId != null ? { projectId: id(args.projectId, GlobalIdEntity.Project) } : {}),
    };
    let change: Change;
    if (kind === "restore") {
      change = { kind, ...target, requestId: id(args.requestId, "DeletionRequest") };
    } else if (kind === "delete") {
      change = { kind, ...target, handle: z.string().min(1).max(128).parse(args.handle) };
    } else {
      change = { kind, ...target, reason: reason.parse(args.reason) };
    }
    if (!ctx.profile.capabilities.includes(capability(change))) {
      throw new AdmissionDenied("tenant:" + (target.projectId ?? target.organizationId), kind);
    }
    const result = await (
      change.kind === "setHold" || change.kind === "clearHold"
        ? operatorHold(ctx.kernel.getServices().broker, ctx.auth, change, args.commandKey)
        : submitLifecycle(ctx.kernel, ctx.auth, change, args.commandKey)
    ).catch((error: unknown) => {
      if (error instanceof Error && error.message === "OPERATOR_ACCESS_DENIED") {
        throw new AdmissionDenied("tenant:" + (target.projectId ?? target.organizationId), kind);
      }
      throw error;
    });
    return {
      ...result,
      requestId: result.requestId
        ? encodeGlobalIdByType(result.requestId, "DeletionRequest")
        : null,
    };
  };
}

export const lifecycleQueries = { organizationStates: list(false), projectStates: list(true) };
export const lifecycleMutations = {
  setHold: mutation("setHold"),
  clearHold: mutation("clearHold"),
  requestDeletion: mutation("delete"),
  restoreTenant: mutation("restore"),
};
