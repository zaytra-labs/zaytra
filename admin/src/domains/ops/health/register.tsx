import dynamic from "next/dynamic";
import { LuActivity } from "react-icons/lu";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-health",
  domain: "ops-operations",
  sidebar: {
    label: "admin.navigation.ops.health",
    icon: <LuActivity />,
    order: 1,
    capability: "health:read",
  },
  items: [
    {
      key: "ops-health",
      path: "/health",
      component: dynamic(() => import("@/domains/ops/health/page/health-page")),
    },
  ],
});
