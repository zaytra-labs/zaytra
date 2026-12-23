import { currentSettings } from "../../repositories/organization/instance.js";
import { uncached } from "@zaytra/cache";
import { organizationGlobalId } from "./organizationGlobalId.js";
import { z } from "zod";
import { GraphQLError } from "graphql";
import { ZodResolver } from "@zaytra/graphql-resolver";
import { GlobalIdEntity } from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import { AuthorizeScript } from "../../scripts/organization/AuthorizeScript.js";
import type { AuthorizeInput } from "../../api/graphql-admin/generated/types.js";
import { AuthorizeInputSchema } from "../../api/graphql-admin/generated/schemas.js";

/**
 * User query field owner.
 * Handles all user-related queries.
 */
export class UserQueryResolver extends IAMType<Record<string, never>> {
  async tenantInstance() {
    const { currentUser, kernel } = this.$ctx;
    if (!currentUser?.id) {
      return null;
    }
    uncached("live-authorization");
    const { settings } = await currentSettings(
      kernel.repository.txManager.getConnection(),
      kernel.workflow.instanceId,
    );
    const { name, defaultLocale, registration, maintenance, banner } = settings;
    return { name, defaultLocale, registration, maintenance, banner };
  }

  /**
   * Get current authenticated user.
   */
  currentUser() {
    if (!this.$ctx.currentUser?.id) {
      return null;
    }
    return this.resolvers.user(this.$ctx.currentUser.id);
  }

  /**
   * Check the live platform session before evaluating the authorization request.
   */
  @ZodResolver(AuthorizeInputSchema())
  async authorizationCheck(args: { input: AuthorizeInput }) {
    const { input } = args;
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id || !currentUser.sessionId) {
      return {
        allowed: false,
        deniedReason: "Not authenticated",
      };
    }

    let organizationId: string;
    try {
      organizationId = z
        .uuid()
        .parse(organizationGlobalId(input.organizationId, GlobalIdEntity.Organization));
    } catch {
      throw new GraphQLError("Invalid organization ID", { extensions: { code: "INVALID_ID" } });
    }

    try {
      const session = await kernel.repository.authSession
        .forRealm({ kind: "platform" })
        .validate(currentUser.id, currentUser.sessionId);
      if (
        session?.kind !== "platform" ||
        session.user.id !== currentUser.id ||
        session.session.id !== currentUser.sessionId
      ) {
        return { allowed: false, deniedReason: "Not authenticated" };
      }
      const result = await kernel.runScript(AuthorizeScript, {
        subject: currentUser.id,
        organizationId,
        domain: input.domain,
        resource: input.resource,
        action: input.action,
      });
      return { allowed: result.allowed, deniedReason: result.deniedReason ?? null };
    } catch {
      // GraphQL supplies the actual response path, including aliases.
      throw new GraphQLError("Unable to check authorization", {
        extensions: { code: "INTERNAL_SERVER_ERROR" },
      });
    }
  }
}
