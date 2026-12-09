"use client";

import { Button, Dropdown } from "antd";
import { LuEllipsis as MoreOutlined, LuPlus as PlusOutlined } from "react-icons/lu";
import { Section } from "zaytra/admin";
import type { RolesSectionProps } from "../../types";
import { RoleCard } from "./role-card";
import { useIntl, FormattedMessage } from "react-intl";
import { EmptyState } from "zaytra/admin";

export function RolesSection({
  roles,
  loading = false,
  onCreateRole,
  onEditRole,
  onDeleteRole,
}: RolesSectionProps) {
  const adminIntl = useIntl();
  const title = adminIntl.formatMessage({
    id: "admin.workspace.organization.page.rolesSection.roles",
  });
  const description = adminIntl.formatMessage({
    id: "admin.workspace.organization.page.rolesSection.manageRolesAndTheirPermissions",
  });

  return (
    <Section
      title={title}
      description={description}
      loading={loading}
      actions={
        loading ? null : (
          <Dropdown
            menu={{
              items: [
                {
                  key: "create",
                  label: adminIntl.formatMessage({
                    id: "admin.workspace.organization.page.rolesSection.createRole",
                  }),
                  icon: <PlusOutlined />,
                },
              ],
              onClick: onCreateRole,
            }}
            trigger={["click"]}
          >
            <Button size="small" icon={<MoreOutlined />} />
          </Dropdown>
        )
      }
    >
      {roles.length === 0 ? (
        <EmptyState
          title={
            <FormattedMessage id="admin.workspace.organization.page.rolesSection.noRolesDefined" />
          }
        />
      ) : (
        roles.map((role) => (
          <RoleCard
            key={role.id}
            role={role}
            onEdit={() => onEditRole(role)}
            onDelete={() => onDeleteRole(role.id)}
          />
        ))
      )}
    </Section>
  );
}
