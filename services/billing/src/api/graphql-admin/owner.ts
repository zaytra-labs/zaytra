import type { ServiceContext } from "@zaytra/service-framework";

export function owner(ctx: ServiceContext) {
  const claims = ctx.adminContext;
  if (
    !claims?.isOrganizationOwner ||
    !claims.organizationId ||
    claims.user.id !== ctx.user?.id ||
    claims.organizationId !== ctx.scope.organizationId ||
    (claims.project && claims.project.organizationId !== claims.organizationId)
  ) {
    throw Error("Billing requires the current organization owner");
  }
  return { org: claims.organizationId, email: claims.user.email, actor: claims.user.id };
}

// The organization slug is a navigation hint. Only the gateway claims select the billing account.
export function billingReturnUrl(base: string, orgName: string | null | undefined) {
  if (!orgName || !/^[a-z0-9][a-z0-9-]{1,62}[a-z0-9]$/.test(orgName)) {
    throw Error("Invalid billing workspace");
  }
  return new URL("/workspace/" + orgName, new URL(base).origin).href;
}
