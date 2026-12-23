import dynamic from "next/dynamic";
import { LuHistory } from "react-icons/lu";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-runs",
  domain: "ops-operations",
  sidebar: {
    label: "admin.navigation.ops.runs",
    icon: <LuHistory />,
    order: 2,
    capability: "health:read",
    activePaths: ["/runs/:runId"],
  },
  items: [
    {
      key: "ops-runs",
      path: "/runs",
      component: dynamic(() => import("@/domains/ops/runs/page/runs-page")),
    },
    {
      key: "ops-run",
      path: "/runs/:runId",
      component: dynamic(() => import("@/domains/ops/runs/page/run-page")),
    },
  ],
});
