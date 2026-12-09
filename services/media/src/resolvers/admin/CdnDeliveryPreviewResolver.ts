import type { CdnDeliveryResult } from "../../infrastructure/cdn/index.js";
import { TypePolicy } from "@zaytra/graphql-resolver";
import { CdnConfigurationResolver } from "./CdnConfigurationResolver.js";
import { CdnRoutingRuleResolver } from "./CdnRoutingRuleResolver.js";
import { MediaType } from "./MediaType.js";

@TypePolicy<CdnDeliveryPreviewResolver>({
  resource: "project.data",
  action: "read",
  organizationId: (resolver) => resolver.$ctx.project.organizationId,
  domain: (resolver) => `project:${resolver.$ctx.project.id}`,
  onDeny: "null",
})
export class CdnDeliveryPreviewResolver extends MediaType<CdnDeliveryResult, CdnDeliveryResult> {
  async $preload() {
    return this.$props;
  }
  async url() {
    return this.$get("url");
  }
  async originUrl() {
    return this.$get("originUrl");
  }
  async fallback() {
    return this.$get("fallback");
  }
  async userErrors() {
    return this.$get("userErrors");
  }

  async configuration() {
    const configuration = await this.$get("configuration");
    return configuration ? this.resolvers.cdnConfiguration(configuration.id) : null;
  }

  async routingRule() {
    const rule = await this.$get("routingRule");
    return rule ? this.resolvers.cdnRoutingRule(rule.id) : null;
  }
}
