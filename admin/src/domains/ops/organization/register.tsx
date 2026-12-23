import dynamic from "next/dynamic";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-organization",
  domain: "ops-tenants",
  items: [
    {
      key: "ops-organization",
      path: "/organizations/:organizationId",
      component: dynamic(() => import("@/domains/ops/organization/page/organization-page")),
    },
    {
      key: "ops-organization-limits",
      path: "/organizations/:organizationId/limits",
      component: dynamic(() => import("@/domains/ops/organization/page/organization-limits-page")),
    },
  ],
});
