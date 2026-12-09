import { registerModule } from "@/registry";
import dynamic from "next/dynamic";
import { LuLandmark as BankOutlined } from "react-icons/lu";

registerModule({
  localization: { scopes: ["workspace", "media"] },
  key: "organization",
  domain: "workspace",
  sidebar: {
    label: "admin.navigation.workspace.organization.organization",
    icon: <BankOutlined />,
    order: 1,
  },
  items: [
    {
      key: "organization",
      path: "/workspace/:orgName",
      component: dynamic(() => import("@/domains/workspace/organization/page/organization-page")),
    },
  ],
});
