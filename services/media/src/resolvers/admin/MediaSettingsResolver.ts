import { encodeGlobalIdByType, GlobalIdEntity } from "@zaytra/graphql-global-id";
import type { AssetGroup } from "../../repositories/models/index.js";
import { PreloadNotFoundError, TypePolicy } from "@zaytra/graphql-resolver";
import { CdnConfigurationResolver } from "./CdnConfigurationResolver.js";
import { CdnRoutingRuleResolver } from "./CdnRoutingRuleResolver.js";
import { MediaType } from "./MediaType.js";

@TypePolicy<MediaSettingsResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class MediaSettingsResolver extends MediaType<string, AssetGroup> {
  async $preload() {
    const assetGroup = await this.$ctx.kernel.repository.assetGroup.findById(this.$props);
    if (
      !assetGroup ||
      assetGroup.ownerType !== "project" ||
      assetGroup.ownerId !== this.$ctx.project.id
    ) {
      throw new PreloadNotFoundError("Media settings not found");
    }
    return assetGroup;
  }

  assetGroupId() {
    return encodeGlobalIdByType(this.$props, GlobalIdEntity.MediaAssetGroup);
  }

  async cdnConfigurations() {
    const rows = await this.$ctx.kernel.repository.cdnConfiguration.getAll(this.$props);
    return rows.map((row) => this.resolvers.cdnConfiguration(row.id));
  }

  async cdnRoutingRules() {
    const rows = await this.$ctx.kernel.repository.cdnRoutingRule.getAll(this.$props);
    return rows.map((row) => this.resolvers.cdnRoutingRule(row.id));
  }
}
