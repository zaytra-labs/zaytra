import dynamic from "next/dynamic";
import { LuSettings } from "react-icons/lu";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-settings",
  domain: "ops-instance",
  sidebar: { label: "admin.navigation.ops.settings", icon: <LuSettings />, order: 1 },
  items: [
    {
      key: "ops-settings",
      path: "/settings",
      component: dynamic(() => import("@/domains/ops/settings/page/settings-page")),
    },
  ],
});
