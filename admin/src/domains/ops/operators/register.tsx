import dynamic from "next/dynamic";
import { LuShield } from "react-icons/lu";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-operators",
  domain: "ops-access",
  sidebar: { label: "admin.navigation.ops.operators", icon: <LuShield />, order: 1 },
  items: [
    {
      key: "ops-operators",
      path: "/operators",
      component: dynamic(() => import("@/domains/ops/operators/page/operators-page")),
    },
  ],
});
