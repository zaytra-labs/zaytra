import dynamic from "next/dynamic";
import { LuFolderKanban } from "react-icons/lu";
import { registerModule } from "@/registry";

registerModule({
  localization: { scopes: ["ops"] },
  key: "ops-projects",
  domain: "ops-tenants",
  sidebar: {
    label: "admin.navigation.ops.projects",
    icon: <LuFolderKanban />,
    order: 2,
    capability: "directory:read",
  },
  items: [
    {
      key: "ops-projects",
      path: "/projects",
      component: dynamic(() => import("@/domains/ops/projects/page/projects-page")),
    },
  ],
});
