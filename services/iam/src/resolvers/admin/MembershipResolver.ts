import { SubgraphReference } from "@zaytra/graphql-resolver";
import { listResources } from "@zaytra/rbac";
import { IAMType } from "./IAMType.js";
import type { Domain } from "../../casbin/CasbinService.js";
import type { ResourceDefinition } from "./interfaces/ResourceDefinition.js";

export interface MembershipInput {
  domain: Domain;
  organizationId: string;
}

/**
 * Membership resolver - resolves membership container for members and roles
 */
@SubgraphReference((ref: { __typename: "Membership"; domain: string; organizationId: string }) => ({
  domain: ref.domain as Domain,
  organizationId: ref.organizationId,
}))
export class MembershipResolver extends IAMType<MembershipInput, MembershipInput> {
  async $preload() {
    return this.$props;
  }

  domain() {
    return this.$props.domain;
  }

  organizationId() {
    return this.$props.organizationId;
  }

  async roles() {
    const { organizationId, domain } = this.$props;

    // Get roles from database via DataLoader
    const roles = await this.$ctx.loaders.rolesByDomain.load({
      organizationId,
      domain,
    });

    return Promise.all(
      roles.map((role) => this.resolvers.role({ organizationId, domain, name: role.name })),
    );
  }

  async members() {
    const { organizationId, domain } = this.$props;

    // Get members for this domain using casbin
    const memberData = await this.$ctx.kernel.repository.casbin.getMembers({
      organizationId,
      domain,
    });

    // Create MemberResolver for each member
    return Promise.all(
      memberData.map((member) =>
        this.resolvers.member({
          userId: member.userId,
          role: member.role,
          domain,
          organizationId,
        }),
      ),
    );
  }

  availableResources(): ResourceDefinition[] {
    const { domain } = this.$props;

    // Select resources based on domain
    const resources = listResources(domain === "org" ? "org" : "project");

    // Map to ResourceDefinition format
    return resources.map(([name, def]) => ({
      name,
      displayName: def.displayName,
      actions: [...def.actions],
      description: def.description,
    }));
  }
}
