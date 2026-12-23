import { PreloadNotFoundError } from "@zaytra/graphql-resolver";
import { IAMType } from "./IAMType.js";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { UserRole } from "../../repositories/models/authorization.js";

export interface MemberInput {
  /** Already loaded with the current role in the same query for a mutation result. */
  assignment?: UserRole;
  userId: string;
  role: string;
  domain: string;
  organizationId: string;
}

/**
 * Member resolver - resolves member with role assignment
 * Loads full data from userRole table including grantedAt and grantedBy
 * Uses DataLoader for batch loading
 */
export class MemberResolver extends IAMType<MemberInput, UserRole> {
  async $preload(): Promise<UserRole> {
    const { organizationId, userId, domain } = this.$props;

    const userRoleData =
      this.$props.assignment ??
      (await this.$ctx.loaders.member.load({
        organizationId,
        userId,
        domain,
      }));

    if (!userRoleData) {
      throw new PreloadNotFoundError(
        `UserRole not found: org=${organizationId}, user=${userId}, domain=${domain}`,
      );
    }

    return userRoleData;
  }

  async id() {
    const id = await this.$get("id");
    return encodeGlobalIdByType(id, GlobalIdEntity.Member);
  }

  user() {
    return this.resolvers.user(this.$props.userId);
  }

  role() {
    return this.$props.role;
  }

  async grantedAt() {
    return (await this.$data).grantedAt;
  }

  async grantedBy() {
    const { grantedBy } = await this.$data;
    return grantedBy ? this.resolvers.user(grantedBy) : null;
  }

  /**
   * Whether this member is the organization owner.
   * Only applicable for org-level membership (domain = "org").
   * Project-level members always return false.
   */
  async isOwner(): Promise<boolean> {
    const { organizationId, userId, domain } = this.$props;

    // Only org-level members can be owners
    if (domain !== "org") {
      return false;
    }

    return this.$ctx.kernel.repository.membership.isOwner(organizationId, userId);
  }
}
