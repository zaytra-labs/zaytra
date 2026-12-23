import dynamic from "next/dynamic";
import { LuBuilding2 } from "react-icons/lu";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-organizations",
  domain: "ops-tenants",
  sidebar: {
    label: "admin.navigation.ops.organizations",
    icon: <LuBuilding2 />,
    order: 1,
    capability: "directory:read",
    activePaths: ["/organizations/:organizationId", "/organizations/:organizationId/limits"],
  },
  items: [
    {
      key: "ops-organizations",
      path: "/organizations",
      component: dynamic(() => import("@/domains/ops/organizations/page/organizations-page")),
    },
  ],
});
