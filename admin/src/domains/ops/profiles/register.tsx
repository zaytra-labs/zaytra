import dynamic from "next/dynamic";
import { LuSettings2 } from "react-icons/lu";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-profiles",
  domain: "ops-entitlements",
  sidebar: {
    label: "admin.navigation.ops.profiles",
    icon: <LuSettings2 />,
    order: 1,
    capability: "profiles:read",
    activePaths: ["/profiles/:code"],
  },
  items: [
    {
      key: "ops-profiles",
      path: "/profiles",
      component: dynamic(() => import("@/domains/ops/profiles/page/profiles-page")),
    },
    {
      key: "ops-profile",
      path: "/profiles/:code",
      component: dynamic(() => import("@/domains/ops/profiles/page/profile-editor-page")),
    },
  ],
});
