/**
 * @e2eScope Members
 * @e2e UI-rldl — Cancel or confirm the deletion of an assigned role
 */
"use client";

import { LuEllipsis, LuEye, LuPencil, LuPlus, LuShieldCheck, LuTrash2 } from "react-icons/lu";
import { useIntl } from "react-intl";
import { ActionMenu, Badge, Button, cn, DataTable, Section, Text } from "zaytra/admin";
import type { ApiRole } from "@/graphql/types";
import type { RolesSectionProps } from "../../types";

/** Levels from the highest to the lowest; `action` is the value of the API. */
const ACCESS_LEVELS = [
  { action: "admin", label: "admin", icon: LuShieldCheck, className: "text-success" },
  { action: "write", label: "edit", icon: LuPencil, className: "text-success" },
  { action: "read", label: "view", icon: LuEye, className: "text-muted-foreground" },
];

/** The highest level that a role has on any resource; system roles mix levels between resources. */
const highestAccess = (role: ApiRole) =>
  ACCESS_LEVELS.find(({ action }) =>
    role.permissions.some((permission) => permission.actions.includes(action)),
  );

export function RolesSection({
  roles,
  loading = false,
  onCreateRole,
  onEditRole,
  onDeleteRole,
}: RolesSectionProps) {
  const intl = useIntl();
  const label = (id: string) =>
    intl.formatMessage({ id: `admin.workspace.organization.page.rolesSection.${id}` });

  return (
    <Section
      variant="plain"
      title={label("roles")}
      description={label("manageRolesAndTheirPermissions")}
      actions={
        <Button variant="outline" size="sm" type="button" disabled={loading} onClick={onCreateRole}>
          <LuPlus aria-hidden />
          {label("createRole")}
        </Button>
      }
    >
      <DataTable
        label={label("roles")}
        rows={roles}
        rowKey={(role) => role.id}
        loading={loading && !roles.length}
        onRowClick={onEditRole}
        empty={label("noRolesDefined")}
        columns={[
          {
            key: "role",
            label: label("role"),
            className: "w-[30%]",
            render: (role) => (
              <span className="flex min-w-0 items-center gap-2">
                <Text strong truncate>
                  {role.displayName}
                </Text>
                {role.isSystem ? (
                  <Badge variant="outline">
                    {intl.formatMessage({ id: "admin.workspace.roleModal.systemRole" })}
                  </Badge>
                ) : null}
              </span>
            ),
          },
          {
            key: "description",
            label: label("description"),
            className: "whitespace-normal",
            render: (role) => role.description,
          },
          {
            key: "access",
            label: label("access"),
            className: "w-[18%]",
            render: (role) => {
              const access = highestAccess(role);
              if (!access) {
                return null;
              }
              const Icon = access.icon;
              return (
                <span className={cn("inline-flex items-center gap-1", access.className)}>
                  <Icon aria-hidden className="size-3.5" />
                  {intl.formatMessage({
                    id: `admin.workspace.roleModal.constants.${access.label}`,
                  })}
                </span>
              );
            },
          },
          {
            key: "actions",
            label: label("actions"),
            hideLabel: true,
            align: "end",
            className: "w-12",
            render: (role) => (
              <ActionMenu
                align="end"
                items={
                  role.isSystem
                    ? [
                        {
                          key: "view",
                          label: intl.formatMessage({
                            id: "admin.workspace.roleModal.constants.view",
                          }),
                          icon: <LuEye />,
                          onClick: () => onEditRole(role),
                        },
                      ]
                    : [
                        {
                          key: "edit",
                          label: label("roleCard.edit"),
                          icon: <LuPencil />,
                          onClick: () => onEditRole(role),
                        },
                        {
                          key: "delete",
                          label: label("roleCard.delete"),
                          icon: <LuTrash2 />,
                          danger: true,
                          onClick: () => onDeleteRole(role.id),
                        },
                      ]
                }
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  aria-label={intl.formatMessage(
                    { id: "admin.workspace.organization.page.rolesSection.roleActions" },
                    { name: role.displayName },
                  )}
                >
                  <LuEllipsis />
                </Button>
              </ActionMenu>
            ),
          },
        ]}
      />
    </Section>
  );
}
