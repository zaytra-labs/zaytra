import { adminContextSubject, authorizeAdminContext } from "@zaytra/request-context";
import { GraphQLError } from "graphql";
import type { ServiceContext } from "../../context/types.js";

export function requireAdminContext(
  { adminContext: claims, currentUser }: ServiceContext,
  requireOrganization = false,
) {
  if (
    !claims?.user?.id ||
    !currentUser?.sessionId ||
    claims.sessionId !== currentUser.sessionId ||
    claims.sub !== adminContextSubject(claims.user.id) ||
    claims.user.id !== currentUser.id ||
    (requireOrganization && !claims.organizationId) ||
    (claims.project && claims.project.organizationId !== claims.organizationId)
  ) {
    throw new GraphQLError("Verified admin context required", {
      extensions: { code: "UNAUTHENTICATED" },
    });
  }
  return claims;
}

export function canReadApplications(
  claims: ReturnType<typeof requireAdminContext>,
  organizationId: string,
) {
  return (
    claims.organizationId === organizationId &&
    authorizeAdminContext(claims, {
      organizationId,
      subject: claims.user.id,
      domain: "org",
      resource: "org.applications",
      action: "read",
    })
  );
}
