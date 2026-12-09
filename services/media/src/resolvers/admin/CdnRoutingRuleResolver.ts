import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { CdnRoutingRule } from "../../repositories/models/index.js";
import { CdnConfigurationResolver } from "./CdnConfigurationResolver.js";
import { MediaType } from "./MediaType.js";

@TypePolicy<CdnRoutingRuleResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class CdnRoutingRuleResolver extends MediaType<string, CdnRoutingRule> {
  async $preload() {
    const assetGroup = await this.$ctx.kernel.repository.assetGroup.findByOwner(
      "project",
      this.$ctx.project.id,
    );
    const rule = assetGroup
      ? await this.$ctx.kernel.repository.cdnRoutingRule.findById(assetGroup.id, this.$props)
      : null;
    if (!rule) {
      throw new PreloadNotFoundError("CDN routing rule not found");
    }
    return rule;
  }

  id() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.CdnRoutingRule);
  }

  async configuration() {
    const id = await this.$get("cdnConfigurationId");
    return this.resolvers.cdnConfiguration(id);
  }

  async name() {
    return this.$get("name");
  }
  async priority() {
    return this.$get("priority");
  }
  async enabled() {
    return this.$get("enabled");
  }
  async conditions() {
    return this.$get("conditions");
  }
  async transformOverrides() {
    return this.$get("transformOverrides");
  }
  async createdAt() {
    return this.$get("createdAt");
  }
  async updatedAt() {
    return this.$get("updatedAt");
  }
}
