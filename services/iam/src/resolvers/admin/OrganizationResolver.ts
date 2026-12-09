import { PreloadNotFoundError, SubgraphReference } from "@zaytra/graphql-resolver";
import {
  decodeGlobalIdByType,
  encodeGlobalIdByType,
  GlobalIdEntity,
} from "@zaytra/graphql-global-id";
import type { Organization } from "../../repositories/models/authorization.js";
import { ORG_DOMAIN } from "../../casbin/CasbinService.js";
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
    const org = await this.$ctx.kernel.repository.organization.findById(this.$props);
    if (!org) {
      throw new PreloadNotFoundError(`Organization not found: ${this.$props}`);
    }
    return org;
  }

  id() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.Organization);
  }

  membership() {
    return this.resolvers.membership({
      domain: ORG_DOMAIN,
      organizationId: this.$props,
    });
  }

  applications(args: Parameters<typeof mapApplicationConnectionInput>[1]) {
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
