import { requireAdminContext, canReadApplications } from "./adminReadContext.js";
import { organizationGlobalId } from "./organizationGlobalId.js";
import type { OrganizationApplicationArgs } from "../../api/graphql-admin/generated/types.js";
import { z } from "zod";
import { membershipRead } from "../../services/membershipRead.js";
import { GraphQLError } from "graphql";
import { rosterPage, type RosterArgs } from "../../repositories/organization/roster.js";
import { PreloadNotFoundError, SubgraphReference } from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import type { Organization } from "../../repositories/models/authorization.js";
import { IAMType } from "./IAMType.js";
import { mapApplicationConnectionInput } from "./ApplicationConnectionResolver.js";

/**
 * Organization resolver - resolves organization domain interface
 */
@SubgraphReference((ref: { __typename?: "Organization"; id: string }) =>
  decodeGlobalIdByType(ref.id, GlobalIdEntity.Organization),
)
export class OrganizationResolver extends IAMType<string, Organization> {
  async $preload() {
    const org = await this.$ctx.loaders.organization.load(this.$props);
    if (!org) {
      throw new PreloadNotFoundError(`Organization not found: ${this.$props}`);
    }
    return org;
  }

  id() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.Organization);
  }

  async members(args: RosterArgs = {}) {
    const {
      adminContext: ctx,
      kernel: { repository },
    } = this.$ctx;
    const denied = () =>
      new GraphQLError("Membership unavailable", { extensions: { code: "FORBIDDEN" } });
    if (!ctx?.user.id || ctx.organizationId !== this.$props) {
      throw denied();
    }
    const input = rosterPage(this.$props, args);
    const page = await membershipRead(repository, this.$props, ctx.user.id, [], async (access) => {
      if (!access.canReadMembers) {
        throw denied();
      }
      return repository.membership.roster(input);
    });
    if (!page) {
      throw denied();
    }
    return this.resolvers.organizationMemberConnection(page);
  }

  membership() {
    return this.resolvers.membership({
      domain: "org",
      organizationId: this.$props,
    });
  }

  application({ id }: OrganizationApplicationArgs) {
    const claims = requireAdminContext(this.$ctx, true);
    let applicationId: string;
    try {
      applicationId = z.uuid().parse(organizationGlobalId(id, GlobalIdEntity.Application));
    } catch {
      throw new GraphQLError("Invalid application ID", { extensions: { code: "INVALID_ID" } });
    }
    if (!canReadApplications(claims, this.$props)) {
      return null;
    }
    return this.resolvers.application({
      id: applicationId,
      organizationId: this.$props,
      applicationsReadAuthorized: true,
    });
  }

  applications(args: Parameters<typeof mapApplicationConnectionInput>[1]) {
    if (!canReadApplications(requireAdminContext(this.$ctx, true), this.$props)) {
      throw new GraphQLError("Applications unavailable", { extensions: { code: "FORBIDDEN" } });
    }
    return this.resolvers.applicationConnection(mapApplicationConnectionInput(this.$props, args));
  }

  async name() {
    return this.$get("name");
  }

  async displayName() {
    return this.$get("displayName");
  }

  async logo() {
    const logoId = await this.$get("logoId");
    if (!logoId) {
      return null;
    }
    // Return federation reference for File type with encoded Global ID
    return {
      __typename: "File" as const,
      id: encodeGlobalIdByType(logoId, GlobalIdEntity.File),
    };
  }

  async createdAt() {
    return this.$get("createdAt");
  }

  async updatedAt() {
    return this.$get("updatedAt");
  }
}
