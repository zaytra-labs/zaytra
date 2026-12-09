import { decodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import { IAMType } from "./IAMType.js";
import type { OrganizationRelayInput } from "../../repositories/organization/OrganizationRepository.js";

/**
 * Input args for the organizations query from GraphQL
 */
interface OrganizationsQueryArgs {
  first?: number | null;
  after?: string | null;
  last?: number | null;
  before?: string | null;
  where?: OrganizationRelayInput["where"];
  orderBy?: Array<{ field: string; direction: "asc" | "desc" }> | null;
}

/**
 * OrganizationQuery namespace resolver.
 * Handles all organization-related queries.
 */
export class OrganizationQueryResolver extends IAMType<Record<string, never>> {
  /**
   * Get organization by ID or name.
   * Provide either id or name, not both.
   */
  async organization(args: { id?: string | null; name?: string | null }) {
    if (args.id) {
      const id = decodeGlobalIdByType(args.id, GlobalIdEntity.Organization);
      return this.resolvers.organization(id);
    }

    if (args.name) {
      const org = await this.$ctx.kernel.repository.organization.findByName(args.name);
      if (!org) {
        return null;
      }
      return this.resolvers.organization(org.id);
    }

    return null;
  }

  /**
   * Get all organizations the current user has access to with cursor pagination.
   * Returns empty connection if user is not authenticated.
   */
  organizations(args: OrganizationsQueryArgs = {}) {
    const { currentUser } = this.$ctx;

    // Return empty connection for unauthenticated users
    // Note: currentUser is always set by middleware, but id will be empty if not authenticated
    if (!currentUser?.id) {
      return this.resolvers.organizationConnection({ userId: "", first: 0 });
    }

    // Transform orderBy from GraphQL format to relay format
    const orderBy = args.orderBy?.map((o) => ({
      field: o.field as "name" | "displayName" | "createdAt" | "updatedAt",
      direction: o.direction,
    }));

    const input: OrganizationRelayInput = {
      userId: currentUser.id,
      first: args.first ?? undefined,
      after: args.after ?? undefined,
      last: args.last ?? undefined,
      before: args.before ?? undefined,
      where: args.where ?? undefined,
      orderBy: orderBy ?? undefined,
    };

    return this.resolvers.organizationConnection(input);
  }
}
