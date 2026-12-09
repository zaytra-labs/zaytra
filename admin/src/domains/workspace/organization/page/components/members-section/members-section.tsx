"use client";

import { useMemo, useCallback } from "react";
import { Typography, Button, Avatar, Dropdown, Table, Tag } from "antd";
import type { MenuProps } from "antd";
import {
  LuEllipsis as MoreOutlined,
  LuUser as UserOutlined,
  LuUserPlus as UserAddOutlined,
} from "react-icons/lu";
import { EmptyState } from "zaytra/admin";
import { Section } from "zaytra/admin";
import type { ApiMember } from "@/graphql/types";
import { useStyles } from "../../organization-page.styles";
import { getInitials, getUserDisplayName, getRoleByName } from "../../utils";
import type { MembersSectionProps } from "../../types";
import { useIntl, FormattedMessage } from "react-intl";

export function MembersSection({
  members,
  roles,
  loading = false,
  onInviteMember,
  onChangeRole,
  onRemoveMember,
}: MembersSectionProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();

  const getMemberActions = useCallback(
    (member: ApiMember): MenuProps["items"] => {
      const roleItems: MenuProps["items"] = roles
        .filter((role) => role.name !== member.role)
        .map((role) => ({
          key: role.id,
          label: role.displayName,
          onClick: () => onChangeRole(member.id, role.name),
        }));

      return [
        {
          key: "view",
          label: adminIntl.formatMessage({
            id: "admin.workspace.organization.page.membersSection.viewProfile",
          }),
        },
        {
          key: "role",
          label: adminIntl.formatMessage({
            id: "admin.workspace.organization.page.membersSection.changeRole",
          }),
          children: roleItems,
        },
        { type: "divider" },
        {
          key: "remove",
          label: adminIntl.formatMessage({
            id: "admin.workspace.organization.page.membersSection.removeFromTeam",
          }),
          danger: true,
          disabled: member.isOwner,
          onClick: () => onRemoveMember(member.id),
        },
      ];
    },
    [roles, onChangeRole, onRemoveMember],
  );

  const columns = useMemo(
    () => [
      {
        title: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.membersSection.member",
        }),
        dataIndex: "user",
        key: "user",
        render: (_: unknown, record: ApiMember) => {
          const displayName = getUserDisplayName(record.user);
          return (
            <div className={styles.memberCell}>
              <Avatar src={record.user.avatar?.url} icon={<UserOutlined />}>
                {getInitials(displayName)}
              </Avatar>
              <div className={styles.memberInfo}>
                <Typography.Text className={styles.memberName}>{displayName}</Typography.Text>
                <Typography.Text className={styles.memberEmail}>
                  {record.user.email}
                </Typography.Text>
              </div>
            </div>
          );
        },
      },
      {
        title: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.membersSection.role",
        }),
        dataIndex: "role",
        key: "role",
        render: (_: unknown, record: ApiMember) => {
          const role = getRoleByName(roles, record.role);
          return (
            <Tag variant="outlined" color={record.isOwner ? "gold" : "default"}>
              {role?.displayName || record.role}
            </Tag>
          );
        },
      },
      {
        title: adminIntl.formatMessage({
          id: "admin.workspace.organization.page.membersSection.actions",
        }),
        key: "actions",
        width: 80,
        render: (_: unknown, record: ApiMember) => (
          <Dropdown
            menu={{ items: getMemberActions(record) }}
            trigger={["click"]}
            disabled={record.isOwner}
          >
            <Button type="text" icon={<MoreOutlined />} />
          </Dropdown>
        ),
      },
    ],
    [styles, roles, getMemberActions],
  );

  if (loading) {
    return (
      <Section
        loading
        title={adminIntl.formatMessage({
          id: "admin.workspace.organization.page.membersSection.teamMembers",
        })}
      />
    );
  }

  return (
    <Section
      title={adminIntl.formatMessage({
        id: "admin.workspace.organization.page.membersSection.teamMembers",
      })}
      actions={
        <Dropdown
          menu={{
            items: [
              {
                key: "add",
                label: adminIntl.formatMessage({
                  id: "admin.workspace.organization.page.membersSection.addMember",
                }),
                icon: <UserAddOutlined />,
              },
            ],
            onClick: onInviteMember,
          }}
          trigger={["click"]}
        >
          <Button size="small" icon={<MoreOutlined />} />
        </Dropdown>
      }
    >
      <Table
        columns={columns}
        dataSource={members}
        rowKey="id"
        pagination={false}
        locale={{
          emptyText: (
            <EmptyState
              title={
                <FormattedMessage id="admin.workspace.organization.page.membersSection.noMembersFound" />
              }
            />
          ),
        }}
      />

      <Typography.Text className={styles.footer}>
        {members.length}{" "}
        <FormattedMessage id="admin.workspace.organization.page.membersSection.members" />
      </Typography.Text>
    </Section>
  );
}
