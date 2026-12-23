import { adminContextAllows } from "zaytra/context";
import type { ServiceContext } from "zaytra/service";

export function tenant(ctx: Pick<ServiceContext, "adminContext">) {
  const claims = ctx.adminContext;
  if (
    !claims?.organizationId ||
    !adminContextAllows(claims, {
      resource: "org.billing",
      domain: "org",
      action: "read",
    })
  )
    throw Error("FORBIDDEN");
  return { org: claims.organizationId, owner: claims.isOrganizationOwner, user: claims.user.id };
}

export function requireOperator(
  ctx: Pick<ServiceContext, "operatorContext">,
  instance: string,
  capability: "read" | "sync",
  targeted: boolean,
) {
  const actor = ctx.operatorContext;
  if (
    !actor ||
    actor.service !== "billing" ||
    actor.instanceId !== instance ||
    !actor.capabilities.includes("billing.accounts:" + capability) ||
    !!actor.target !== targeted ||
    (targeted && !actor.target?.organizationId) ||
    actor.target?.projectId
  )
    throw Error("FORBIDDEN");
  return actor;
}
