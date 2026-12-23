import { registerModule } from "@/registry";
import { LuBell, LuBlocks, LuFolderOpen, LuHistory, LuSettings } from "react-icons/lu";
import dynamic from "next/dynamic";

registerModule({
  localization: { scopes: ["system", "media", "apps"] },
  key: "system-files",
  domain: "system",
  sidebar: {
    label: "admin.navigation.system.files",
    icon: <LuFolderOpen />,
    order: -1,
  },
  items: [
    {
      key: "files-list",
      path: "/:orgName/:projectName/files",
      component: dynamic(() => import("@/domains/media/page/page")),
    },
  ],
});

registerModule({
  localization: {
    scopes: ["system", "media", "apps"],
  },
  key: "system-settings",
  domain: "system",
  sidebar: {
    label: "admin.navigation.system.settings",
    icon: <LuSettings />,
    order: 1,
  },
  items: [
    {
      key: "general-settings",
      path: "/:orgName/:projectName/system/settings/general",
      sidebar: {
        label: "admin.navigation.system.general",
        icon: <LuSettings />,
        order: 1,
      },
      component: dynamic(() => import("@/domains/system/general-settings/page/page")),
    },
    {
      key: "notifications",
      path: "/:orgName/:projectName/system/notifications",
      sidebar: {
        label: "admin.navigation.system.notifications",
        icon: <LuBell />,
        order: 2,
        activePaths: ["/:orgName/:projectName/system/notifications/:audience"],
      },
      component: dynamic(() => import("@/domains/system/notifications/page/page")),
    },
    {
      key: "staff-notifications",
      path: "/:orgName/:projectName/system/notifications/staff",
      component: dynamic(() => import("@/domains/system/notifications/staff/page")),
    },
    {
      key: "system-apps",
      path: "/:orgName/:projectName/system/settings/apps",
      sidebar: {
        label: "admin.navigation.system.apps",
        icon: <LuBlocks />,
        order: 3,
      },
      component: dynamic(() => import("@/domains/system/apps/page/page")),
    },
  ],
});

registerModule({
  localization: { scopes: ["system", "media", "apps"] },
  key: "system-activity",
  domain: "system",
  sidebar: {
    label: "admin.navigation.system.activity",
    icon: <LuHistory />,
    order: 5,
  },
  items: [
    {
      key: "system-audit-log",
      path: "/:orgName/:projectName/system/activity/audit-log",
      sidebar: {
        label: "admin.navigation.system.auditLog",
        icon: <LuHistory />,
        order: 1,
      },
      component: dynamic(() => import("@/domains/audit/page/page")),
    },
  ],
});
