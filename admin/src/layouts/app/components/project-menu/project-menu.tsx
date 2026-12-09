"use client";

import { Avatar, Dropdown, Typography, Flex } from "antd";
import { createStyles } from "antd-style";
import { MdLogout, MdOutlineAccountCircle, MdBusiness } from "react-icons/md";
import { HiMiniChevronUpDown } from "react-icons/hi2";
import { MdLightMode, MdDarkMode, MdBrightness4, MdCheck } from "react-icons/md";
import type { MenuProps } from "antd";
import { useRouter } from "next/navigation";

import { useThemeContext } from "@/ui-kit/theme";
import { useProject, useWorkspace } from "@/domains/workspace";
import { useSession, useSignOut } from "@/domains/auth";
import { LuFolderKanban as ProjectOutlined } from "react-icons/lu";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ css, token }, { isCollapsed }: { isCollapsed: boolean }) => ({
  container: css`
    margin-top: 21px;
    margin-bottom: ${token.paddingXS}px;
    border-radius: ${token.borderRadius}px;
    color: ${token.colorText};
    transition:
      color 0.2s ease,
      width 0.2s ease;
    flex-wrap: nowrap;
    width: ${isCollapsed ? `calc(100% - ${token.paddingXS}px)` : `calc(100% - ${token.padding}px)`};

    &:hover {
      cursor: pointer;
      color: ${token.colorTextSecondary};
    }
  `,
  dropdownContent: css`
    min-width: 220px;
    max-width: 300px;
    padding-top: ${token.paddingXS}px;
    padding-bottom: ${token.paddingXS}px;
  `,
  triggerWrapper: css`
    padding: ${token.paddingXS}px;
    padding-left: ${token.paddingSM}px;
    overflow: hidden;
    border-radius: ${token.borderRadius}px;
    transition: background-color 0.2s ease;
    &:hover {
      background-color: ${token.colorFillTertiary};
    }
  `,
  avatar: css`
    flex-shrink: 0;

    img {
      object-fit: cover;
    }
  `,
  projectInfo: css`
    flex-grow: 1;
    overflow: hidden;
    max-height: 48px;
    opacity: ${isCollapsed ? 0 : 1};
    width: ${isCollapsed ? 0 : "auto"};
    transition: all 0.2s ease;
  `,
  orgName: css`
    font-size: ${token.fontSizeSM}px;
    color: ${token.colorTextSecondary};
    margin-top: -4px;
  `,
  chevron: css`
    margin-right: ${token.paddingXXS}px;
  `,
  userInfoWrapper: css`
    cursor: default;
  `,
  userEmail: css`
    margin-top: -10px;
    color: ${token.colorTextSecondary};
    font-size: ${token.fontSizeSM}px;
  `,
}));

interface Props {
  isCollapsed: boolean;
}

export const ProjectMenu = ({ isCollapsed }: Props) => {
  const adminIntl = useIntl();
  const { styles } = useStyles({ isCollapsed });
  const { themePreference, setThemePreference } = useThemeContext();
  const router = useRouter();
  const workspace = useWorkspace();
  const project = useProject();
  const { user } = useSession();
  const { signOut } = useSignOut();
  const navigate = (path: string) => {
    router.push(path);
  };

  // Get display values from context or fallback
  const projectName = project?.displayName ?? "Select Project";
  const orgName = workspace.organization?.displayName ?? "";
  // Build user display name from firstName/lastName or fallback to email
  const userName = user?.firstName
    ? `${user.firstName}${user.lastName ? ` ${user.lastName}` : ""}`
    : (user?.email ?? "User");
  const userEmail = user?.email ?? "";

  const themeOptions = [
    {
      key: "light",
      label: adminIntl.formatMessage({
        id: "admin.core.app.projectMenu.light",
      }),
      icon: <MdLightMode />,
    },
    {
      key: "dark",
      label: adminIntl.formatMessage({
        id: "admin.core.app.projectMenu.dark",
      }),
      icon: <MdDarkMode />,
    },
    {
      key: "auto",
      label: adminIntl.formatMessage({
        id: "admin.core.app.projectMenu.auto",
      }),
      icon: <MdBrightness4 />,
    },
  ] as const;

  const items: MenuProps["items"] = [
    {
      key: "current",
      type: "group" as const,
      label: (
        <Flex gap="small" align="center" data-testid="project-menu-current">
          <Typography.Text ellipsis>{projectName}</Typography.Text>
        </Flex>
      ),
    },
    {
      type: "divider" as const,
      key: "divider-1",
    },
    {
      key: "info",
      type: "group" as const,
      label: (
        <Flex gap="small" align="center" data-testid="project-menu-user-info">
          <Flex gap="small" justify="center" vertical className={styles.userInfoWrapper}>
            <Typography.Text strong>{userName}</Typography.Text>
            <Typography.Text className={styles.userEmail}>{userEmail}</Typography.Text>
          </Flex>
        </Flex>
      ),
    },
    {
      type: "divider" as const,
      key: "divider-2",
    },
    {
      key: "theme",
      label: (
        <Flex gap="small" align="center" data-testid="project-menu-theme">
          {themeOptions.find((t) => t.key === themePreference)?.icon}
          <Typography.Text>
            <FormattedMessage id="admin.core.app.projectMenu.theme" />
          </Typography.Text>
        </Flex>
      ),
      children: themeOptions.map((option) => ({
        key: `theme-${option.key}`,
        onClick: () => setThemePreference(option.key),
        label: (
          <Flex gap="small" align="center" justify="space-between" style={{ minWidth: 100 }}>
            <Flex gap="small" align="center">
              {option.icon}
              <Typography.Text>{option.label}</Typography.Text>
            </Flex>
            {themePreference === option.key && <MdCheck />}
          </Flex>
        ),
      })),
    },
    {
      type: "divider" as const,
      key: "divider-3",
    },
    {
      key: "organization",
      onClick: () => navigate("/workspace"),
      label: (
        <Flex gap="small" align="center" data-testid="project-menu-organization">
          <MdBusiness />
          <Typography.Text>
            <FormattedMessage id="admin.core.app.projectMenu.workspace" />
          </Typography.Text>
        </Flex>
      ),
    },
    {
      key: "account",
      onClick: () => navigate("/profile"),
      label: (
        <Flex gap="small" align="center" data-testid="project-menu-account">
          <MdOutlineAccountCircle />
          <Typography.Text>
            <FormattedMessage id="admin.core.app.projectMenu.account" />
          </Typography.Text>
        </Flex>
      ),
    },
    {
      type: "divider" as const,
      key: "divider-4",
    },

    {
      key: "logout",
      onClick: () => signOut(),
      label: (
        <Flex gap="small" align="center" data-testid="project-menu-logout">
          <MdLogout />
          <Typography.Text>
            <FormattedMessage id="admin.core.app.projectMenu.logout" />
          </Typography.Text>
        </Flex>
      ),
    },
  ];

  return (
    <Flex data-testid="project-menu" className={styles.container}>
      <Dropdown
        trigger={["click"]}
        menu={{
          items,
          selectedKeys: [`theme-${themePreference}`],
          className: "project-menu-dropdown",
        }}
        placement="bottomRight"
      >
        <Flex
          gap="small"
          align="center"
          style={{ width: "100%" }}
          className={styles.triggerWrapper}
        >
          <Avatar
            size={32}
            shape="square"
            className={styles.avatar}
            src={project?.brand.squareLogo?.url}
            icon={<ProjectOutlined />}
          />
          <Flex vertical className={styles.projectInfo}>
            <Typography.Text ellipsis strong>
              {projectName}
            </Typography.Text>
            {orgName && (
              <Typography.Text ellipsis className={styles.orgName}>
                {orgName}
              </Typography.Text>
            )}
          </Flex>
          {!isCollapsed && <HiMiniChevronUpDown size={18} className={styles.chevron} />}
        </Flex>
      </Dropdown>
    </Flex>
  );
};
