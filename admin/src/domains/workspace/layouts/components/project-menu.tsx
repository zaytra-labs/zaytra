"use client";

import {
  LuBuilding2,
  LuCircleUserRound,
  LuFolderKanban as ProjectOutlined,
  LuLogOut,
  LuMoon,
  LuSun,
} from "react-icons/lu";
import { HiMiniChevronUpDown } from "react-icons/hi2";
import { useRouter } from "next/navigation";

import { useThemeItems } from "@/layouts/shell/theme-menu";
import { useThemeContext } from "@/ui-kit/theme";
import { useProject, useWorkspace } from "@/domains/workspace";
import { useSession, useSignOut } from "@/domains/auth";
import { useIntl, FormattedMessage } from "react-intl";
import { ActionMenu, Text, cn, Avatar, AvatarFallback, type ActionMenuItem } from "zaytra/admin";

const styles = {
  container: "flex-none p-2",
  trigger:
    "flex h-12 w-full min-w-0 items-center gap-2 overflow-hidden rounded-md p-2 text-left outline-none transition-colors hover:bg-sidebar-accent/60 focus-visible:ring-[3px] focus-visible:ring-sidebar-ring/50 data-[state=open]:bg-sidebar-accent",
  triggerCollapsed: "size-8 justify-center p-0",
  mark: "size-8 rounded-md",
  markIcon: "rounded-md bg-primary text-primary-foreground",
  projectInfo: "flex min-w-0 flex-1 flex-col",
  chevron: "size-4 flex-none text-muted-foreground",
  userEmail: "text-xs text-muted-foreground",
};

interface Props {
  isCollapsed: boolean;
}

export const ProjectMenu = ({ isCollapsed }: Props) => {
  const adminIntl = useIntl();
  const { isDark } = useThemeContext();
  const themeItems = useThemeItems();
  const router = useRouter();
  const workspace = useWorkspace();
  const project = useProject();
  const { user } = useSession();
  const { signOut } = useSignOut();
  const navigate = (path: string) => {
    router.push(path);
  };

  // Get display values from context or fallback
  const projectName =
    project?.displayName ??
    adminIntl.formatMessage({ id: "admin.core.app.projectMenu.selectProject" });
  const orgName = workspace.organization?.displayName ?? "";
  // Build user display name from firstName/lastName or fallback to email
  const userName = user?.firstName
    ? `${user.firstName}${user.lastName ? ` ${user.lastName}` : ""}`
    : (user?.email ?? "User");
  const userEmail = user?.email ?? "";

  const items: ActionMenuItem[] = [
    {
      type: "group",
      key: "current",
      label: (
        <span className="block truncate" data-testid="project-menu-current">
          {projectName}
        </span>
      ),
      children: [],
    },
    { type: "divider", key: "divider-1" },
    {
      type: "group",
      key: "info",
      label: (
        <span className="flex cursor-default flex-col" data-testid="project-menu-user-info">
          <Text strong className="text-sm text-foreground">
            {userName}
          </Text>
          <Text className={styles.userEmail}>{userEmail}</Text>
        </span>
      ),
      children: [],
    },
    { type: "divider", key: "divider-2" },
    {
      key: "theme",
      icon: isDark ? <LuMoon /> : <LuSun />,
      label: (
        <span data-testid="project-menu-theme">
          <FormattedMessage id="admin.core.app.projectMenu.theme" />
        </span>
      ),
      children: themeItems,
    },
    { type: "divider", key: "divider-3" },
    {
      key: "organization",
      icon: <LuBuilding2 />,
      onClick: () => navigate("/workspace"),
      "data-testid": "project-menu-organization",
      label: <FormattedMessage id="admin.core.app.projectMenu.workspace" />,
    },
    {
      key: "account",
      icon: <LuCircleUserRound />,
      onClick: () => navigate("/profile"),
      "data-testid": "project-menu-account",
      label: <FormattedMessage id="admin.core.app.projectMenu.account" />,
    },
    { type: "divider", key: "divider-4" },
    {
      key: "logout",
      icon: <LuLogOut />,
      onClick: () => signOut(),
      "data-testid": "project-menu-logout",
      label: <FormattedMessage id="admin.core.app.projectMenu.logout" />,
    },
  ];

  return (
    <div className={styles.container} data-testid="project-menu">
      <ActionMenu items={items} align="start" contentClassName="min-w-55 max-w-75 py-2">
        <button
          type="button"
          aria-label={isCollapsed ? projectName : undefined}
          className={cn(styles.trigger, isCollapsed && styles.triggerCollapsed)}
        >
          <Avatar className={styles.mark}>
            <AvatarFallback className={styles.markIcon}>
              <ProjectOutlined />
            </AvatarFallback>
          </Avatar>
          {isCollapsed ? null : (
            <>
              <span className={styles.projectInfo}>
                <Text strong truncate>
                  {projectName}
                </Text>
                {orgName ? (
                  <Text tone="secondary" truncate className="text-xs">
                    {orgName}
                  </Text>
                ) : null}
              </span>
              <HiMiniChevronUpDown aria-hidden className={styles.chevron} />
            </>
          )}
        </button>
      </ActionMenu>
    </div>
  );
};
