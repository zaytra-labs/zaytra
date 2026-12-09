"use client";

import { Typography, Avatar, Flex, theme } from "antd";
import { LuLandmark as BankOutlined, LuChevronRight as RightOutlined } from "react-icons/lu";
import { useStyles } from "../../organizations-page.styles";
import type { OrganizationItemProps } from "../../types";

function getColorFromString(str: string): string {
  const colors = ["blue", "purple", "green", "orange", "cyan", "magenta"];
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = str.charCodeAt(i) + ((hash << 5) - hash);
  }
  return colors[Math.abs(hash) % colors.length];
}

export function OrganizationItem({ organization, onClick }: OrganizationItemProps) {
  const { styles } = useStyles();
  const { token } = theme.useToken();
  const color = getColorFromString(organization.id);

  return (
    <div className={styles.organizationItem} onClick={onClick}>
      <Flex align="center">
        <Avatar
          size="large"
          src={organization.logo?.url}
          style={
            organization.logo?.url
              ? undefined
              : { backgroundColor: `var(--ant-${color}-2, ${token.colorPrimaryBg})` }
          }
        >
          {!organization.logo?.url && (
            <BankOutlined
              style={{
                color: `var(--ant-${color}-6, ${token.colorPrimary})`,
                fontSize: 20,
              }}
            />
          )}
        </Avatar>
        <div className={styles.organizationInfo}>
          <Typography.Text className={styles.organizationName}>
            {organization.displayName}
          </Typography.Text>
          <div className={styles.organizationSlug}>{organization.name}</div>
        </div>
      </Flex>
      <Typography.Text type="secondary">
        <RightOutlined />
      </Typography.Text>
    </div>
  );
}
