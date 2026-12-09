import { ZodResolver } from "@zaytra/graphql-resolver";
import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import { AuthorizeScript } from "../../scripts/organization/AuthorizeScript.js";
import type { AuthorizeInput } from "../../api/graphql-admin/generated/types.js";
import { AuthorizeInputSchema } from "../../api/graphql-admin/generated/schemas.js";

/**
 * UserQuery namespace resolver.
 * Handles all user-related queries.
 */
export class UserQueryResolver extends IAMType<Record<string, never>> {
  /**
   * Get current authenticated user.
   */
  current() {
    if (!this.$ctx.currentUser) {
      return null;
    }
    return this.resolvers.user(this.$ctx.currentUser.id);
  }

  /**
   * Get all active sessions for the current user.
   */
  async mySessions() {
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id) {
      return [];
    }

    const sessions = await kernel.repository.authSession
      .forPlatform()
      .getUserSessions(currentUser.id);
    const currentSessionId = currentUser.sessionId;

    return Promise.all(
      sessions.map((session) => this.resolvers.session({ session, currentSessionId })),
    );
  }

  /**
   * Check if current user has permission for resource:action.
   * Named 'checkPermission' in GraphQL schema as 'authorize'.
   *
   * Authorization hierarchy:
   * 1. Owner bypass: Organization owner has implicit access to everything in the org
   * 2. RBAC check: Falls back to Casbin for role-based access
   */
  @ZodResolver(AuthorizeInputSchema())
  async authorize(args: { input: AuthorizeInput }) {
    const { input } = args;
    const { currentUser, kernel } = this.$ctx;

    if (!currentUser?.id) {
      return {
        allowed: false,
        reason: "Not authenticated",
      };
    }

    const organizationId = decodeGlobalIdByType(input.organizationId, GlobalIdEntity.Organization);

    const result = await kernel.runScript(AuthorizeScript, {
      subject: currentUser.id,
      organizationId,
      domain: input.domain,
      resource: input.resource,
      action: input.action,
    });

    return {
      allowed: result.allowed,
      reason: result.deniedReason ?? null,
    };
  }
}
