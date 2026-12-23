import { AuthorizationError } from "@zaytra/service-runtime";
import type { AdminContextClaims } from "@zaytra/request-context";

/**
 * Drop only the UI selection after verifying its original tenant. A foreign organization answers as
 * a missing one, so the caller cannot learn that it exists.
 */
export function organizationContext(ctx: AdminContextClaims | undefined, organizationId: string) {
  if (!ctx) {
    return undefined;
  }
  if (
    !ctx.user.id.trim() ||
    ctx.organizationId !== organizationId ||
    (ctx.project && (!ctx.project.id.trim() || ctx.project.organizationId !== organizationId))
  ) {
    throw new AuthorizationError(
      [{ code: "NOT_FOUND", message: "Organization not found", field: ["organizationId"] }],
      "organization",
      "write",
    );
  }
  return ctx.project
    ? { ...ctx, project: null, permissions: ctx.permissions.filter((p) => p.domain === "org") }
    : ctx;
}
