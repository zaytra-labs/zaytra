import { ProjectLayout } from "@/domains/workspace/layouts/project-layout";
import { registerDomain } from "@/registry";
import { LuSettings2 } from "react-icons/lu";

registerDomain({
  key: "system",
  layout: ProjectLayout,
  sidebar: {
    label: "admin.navigation.system.system",
    icon: <LuSettings2 />,
    order: 9,
  },
});
