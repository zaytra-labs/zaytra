import { registerModule } from "@/registry";
import { LuFolderOpen as FolderOpenOutlined } from "react-icons/lu";
import { LuHistory as HistoryOutlined } from "react-icons/lu";
import { LuSettings as SettingOutlined } from "react-icons/lu";
import dynamic from "next/dynamic";

registerModule({
  localization: { scopes: ["system", "media", "apps"] },
  key: "system-files",
  domain: "system",
  sidebar: {
    label: "admin.navigation.system.files",
    icon: <FolderOpenOutlined />,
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
    icon: <SettingOutlined />,
    order: 1,
  },
  items: [
    {
      key: "general-settings",
      path: "/:orgName/:projectName/system/settings/general",
      sidebar: {
        label: "admin.navigation.system.general",
        icon: null,
        order: 1,
      },
      component: dynamic(() => import("@/domains/system/general-settings/page/page")),
    },
    {
      key: "notifications",
      path: "/:orgName/:projectName/system/notifications",
      sidebar: {
        label: "admin.navigation.system.notifications",
        icon: null,
        order: 2,
      },
      component: dynamic(() => import("@/domains/system/notifications/page/page")),
    },
    {
      key: "sender-domains",
      path: "/:orgName/:projectName/system/notifications/sender-domains",
      disabled: true,
      component: dynamic(() => import("@/domains/system/sender-domains/page/page")),
    },
    {
      key: "user-notifications",
      path: "/:orgName/:projectName/system/notifications/users",
      component: dynamic(() => import("@/domains/system/notifications/users/page")),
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
        icon: null,
        order: 3,
      },
      component: dynamic(() => import("@/domains/system/apps/page/page")),
    },
  ],
});

registerModule({
  localization: { scopes: ["system", "media", "apps"] },
  key: "system-access",
  domain: "system",
  items: [
    {
      key: "system-users",
      path: "/:orgName/:projectName/system/access/users",
      disabled: true,
      sidebar: {
        label: "admin.navigation.system.users",
        icon: null,
        order: 1,
      },
      component: dynamic(() => import("@/domains/system/users/page/page")),
    },
    {
      key: "system-roles",
      path: "/:orgName/:projectName/system/access/roles",
      disabled: true,
      sidebar: {
        label: "admin.navigation.system.roles",
        icon: null,
        order: 2,
      },
      component: dynamic(() => import("@/domains/system/roles/page/page")),
    },
  ],
});

registerModule({
  localization: { scopes: ["system", "media", "apps"] },
  key: "system-activity",
  domain: "system",
  sidebar: {
    label: "admin.navigation.system.activity",
    icon: <HistoryOutlined />,
    order: 5,
  },
  items: [
    {
      key: "system-audit-log",
      path: "/:orgName/:projectName/system/activity/audit-log",
      sidebar: {
        label: "admin.navigation.system.auditLog",
        icon: null,
        order: 1,
      },
      component: dynamic(() => import("@/domains/audit/page/page")),
    },
    {
      key: "system-workflow-control",
      path: "/:orgName/:projectName/system/activity/workflow-control",
      sidebar: {
        label: "admin.navigation.system.workflowControl",
        icon: null,
        order: 2,
      },
      component: dynamic(() => import("@/domains/system/workflow-control/page/page")),
    },
  ],
});
