import { membershipRead } from "../../services/membershipRead.js";
import { projectDomainId } from "../../authorization/accessScope.js";
import { authorizeAdminContext } from "@zaytra/request-context";
import { PreloadNotFoundError } from "@zaytra/graphql-resolver";
import { SubgraphReference } from "@zaytra/graphql-resolver";
import { listResources } from "@zaytra/rbac";
import { IAMType } from "./IAMType.js";
import type { Domain } from "@zaytra/rbac";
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
    const { organizationId, domain } = this.$props;
    if (this.$ctx.adminContext?.organizationId !== organizationId) {
      throw new PreloadNotFoundError("Organization not found");
    }
    if (domain !== "org") {
      const ctx = this.$ctx.adminContext;
      const id = projectDomainId(domain);
      const project =
        id &&
        ctx?.organizationId === organizationId &&
        (authorizeAdminContext(ctx, {
          organizationId,
          domain: "org",
          resource: "org.projects",
          action: "read",
        }) ||
          authorizeAdminContext(ctx, {
            organizationId,
            domain,
            resource: "project.profile",
            action: "read",
          })) &&
        (await this.$ctx.loaders.project.load({ id, organizationId }));
      if (!project || project.organizationId !== organizationId) {
        throw new PreloadNotFoundError("Project not found");
      }
    }
    return this.$props;
  }

  domain() {
    return this.$props.domain;
  }

  organizationId() {
    return this.$props.organizationId;
  }

  async roles() {
    const { organizationId, domain } = await this.$data;

    // Get roles from database via DataLoader
    const roles = await this.$ctx.loaders.rolesByDomain.load({
      organizationId,
      domain,
    });

    return Promise.all(
      roles.map((role) =>
        this.resolvers.role({
          organizationId,
          domain,
          name: role.name,
          roleId: role.id,
          view: role,
        }),
      ),
    );
  }

  async members() {
    const { organizationId, domain } = await this.$data;
    const {
      adminContext: ctx,
      kernel: { repository },
    } = this.$ctx;
    if (!ctx?.user.id || ctx.organizationId !== organizationId) {
      throw new PreloadNotFoundError("Membership unavailable");
    }
    const memberData = await membershipRead(
      repository,
      organizationId,
      ctx.user.id,
      [domain],
      async (access) => {
        if (!access.canReadMembers || !access.ready(domain)) {
          return null;
        }
        return repository.role.getDomainMembers(organizationId, domain);
      },
    );
    if (!memberData) {
      throw new PreloadNotFoundError("Membership unavailable");
    }
    // Create MemberResolver for each member
    return Promise.all(
      memberData.map((member) =>
        this.resolvers.member({
          assignment: member.assignment,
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
