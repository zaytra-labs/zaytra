"use client";

import { Typography, Avatar, Flex, Tag, theme } from "antd";
import { LuFolderKanban as ProjectOutlined, LuChevronRight as RightOutlined } from "react-icons/lu";
import { ProjectStatus } from "@/graphql/types";
import { useStyles } from "../../organization-page.styles";
import type { ProjectItemProps } from "../../types";
import { FormattedMessage } from "react-intl";

function getColorFromString(str: string): string {
  const colors = ["blue", "purple", "green", "orange", "cyan", "magenta"];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

export function ProjectItem({ project, onClick }: ProjectItemProps) {
  const { styles, cx } = useStyles();
  const { token } = theme.useToken();
  const isActive = project.status === ProjectStatus.Active;
  const color = getColorFromString(project.id);

  return (
    <div
      className={cx(styles.projectItem, !isActive && styles.projectItemDisabled)}
      onClick={onClick}
    >
      <Flex align="center">
        <Avatar
          size="large"
          style={{
            backgroundColor: isActive
              ? `var(--ant-${color}-2, ${token.colorPrimaryBg})`
              : token.colorFillTertiary,
          }}
        >
          <ProjectOutlined
            style={{
              color: isActive
                ? `var(--ant-${color}-6, ${token.colorPrimary})`
                : token.colorTextTertiary,
              fontSize: 20,
            }}
          />
        </Avatar>
        <div className={styles.projectInfo}>
          <Typography.Text className={styles.projectName}>{project.displayName}</Typography.Text>
          <div className={styles.projectSlug}>{project.name}</div>
        </div>
      </Flex>
      <Flex align="center" gap={8}>
        <Tag variant="outlined" color={isActive ? "success" : "default"}>
          {isActive ? (
            <FormattedMessage id="admin.workspace.organization.page.projectsSection.projectItem.active" />
          ) : (
            <FormattedMessage id="admin.workspace.organization.page.projectsSection.projectItem.inactive" />
          )}
        </Tag>
        <Typography.Text type="secondary">
          <RightOutlined />
        </Typography.Text>
      </Flex>
    </div>
  );
}
