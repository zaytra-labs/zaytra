"use client";

import { Typography, Button, Dropdown } from "antd";
import {
  LuShield as SafetyOutlined,
  LuPencil as EditOutlined,
  LuEye as EyeOutlined,
  LuTrash2 as DeleteOutlined,
  LuEllipsis as MoreOutlined,
} from "react-icons/lu";
import { useStyles } from "../../organization-page.styles";
import type { RoleCardProps } from "../../types";
import { useIntl } from "react-intl";

const roleIcons: Record<string, React.ReactNode> = {
  admin: (
    <Typography.Text type="success">
      <SafetyOutlined />
    </Typography.Text>
  ),
  editor: (
    <Typography.Text type="success">
      <EditOutlined />
    </Typography.Text>
  ),
  viewer: (
    <Typography.Text type="secondary">
      <EyeOutlined />
    </Typography.Text>
  ),
  member: (
    <Typography.Text type="secondary">
      <EyeOutlined />
    </Typography.Text>
  ),
};

export function RoleCard({ role, onEdit, onDelete }: RoleCardProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();

  return (
    <div className={styles.roleCard} onClick={onEdit}>
      <div className={styles.roleInfo}>
        <span className={styles.roleIcon}>{roleIcons[role.name] || roleIcons.member}</span>
        <div className={styles.roleDetails}>
          <Typography.Text className={styles.roleName}>{role.displayName}</Typography.Text>
          <Typography.Text className={styles.roleDescription}>{role.description}</Typography.Text>
        </div>
      </div>

      {!role.isSystem && (
        <Dropdown
          menu={{
            items: [
              {
                key: "edit",
                label: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.rolesSection.roleCard.edit",
                }),
                icon: <EditOutlined />,
              },
              {
                key: "delete",
                label: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.rolesSection.roleCard.delete",
                }),
                icon: <DeleteOutlined />,
                danger: true,
              },
            ],
            onClick: ({ key, domEvent }) => {
              domEvent.stopPropagation();
              if (key === "edit") {
                onEdit?.();
              }
              if (key === "delete") {
                onDelete?.();
              }
            },
          }}
          trigger={["click"]}
        >
          <Button
            variant="text"
            color="default"
            size="small"
            icon={<MoreOutlined />}
            onClick={(e) => e.stopPropagation()}
          />
        </Dropdown>
      )}
    </div>
  );
}
