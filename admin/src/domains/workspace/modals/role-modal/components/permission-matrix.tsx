"use client";

import { FormattedMessage, useIntl } from "react-intl";
import type { ApiResourceDefinition } from "@/graphql/types";
import { Checkbox, DataTable, Text } from "zaytra/admin";
import { PERMISSION_LEVELS } from "../constants";
import type { FormPermission } from "../types";

interface IPermissionMatrixProps {
  resources: readonly ApiResourceDefinition[];
  permissions: FormPermission[];
  onChange: (permissions: FormPermission[]) => void;
  disabled?: boolean;
}

/**
 * Access level of a role per resource. Levels are cumulative: Admin includes Edit, Edit includes
 * View, so checking a level checks the lower ones and unchecking it keeps the level below.
 */
export const PermissionMatrix = ({
  resources,
  permissions,
  onChange,
  disabled = false,
}: IPermissionMatrixProps) => {
  const intl = useIntl();

  const levelOf = (resource: string) => {
    const action = permissions.find((permission) => permission.resource === resource)?.action;
    return PERMISSION_LEVELS.findIndex((level) => level.action === action);
  };
  const setLevel = (resource: string, level: number) =>
    onChange(
      permissions.map((permission) =>
        permission.resource === resource
          ? { ...permission, action: PERMISSION_LEVELS[level]?.action ?? null }
          : permission,
      ),
    );

  return (
    <div className="flex flex-col gap-2">
      <Text strong>
        <FormattedMessage id="admin.workspace.roleModal.permissionMatrix.permissionMatrix" />
      </Text>
      <DataTable
        label={intl.formatMessage({
          id: "admin.workspace.roleModal.permissionMatrix.permissionMatrix",
        })}
        rows={resources}
        rowKey={(resource) => resource.name}
        rowTestId={(resource) => `permission-${resource.name}`}
        columns={[
          {
            key: "resource",
            label: <FormattedMessage id="admin.workspace.roleModal.permissionMatrix.resource" />,
            render: (resource) => (
              <div className="flex flex-col">
                <Text strong>{resource.displayName ?? resource.name}</Text>
                {resource.description ? (
                  <Text tone="secondary" className="text-xs">
                    {resource.description}
                  </Text>
                ) : null}
              </div>
            ),
          },
          ...PERMISSION_LEVELS.map((level, index) => ({
            key: level.action,
            label: (
              <span title={intl.formatMessage({ id: level.description })}>
                {intl.formatMessage({ id: level.label })}
              </span>
            ),
            className: "w-28 text-center",
            render: (resource: ApiResourceDefinition) => (
              <Checkbox
                aria-label={`${resource.displayName ?? resource.name}: ${intl.formatMessage({ id: level.label })}`}
                checked={levelOf(resource.name) >= index}
                disabled={disabled}
                onCheckedChange={(checked) =>
                  setLevel(resource.name, checked === true ? index : index - 1)
                }
              />
            ),
          })),
        ]}
      />
      <Text tone="secondary">
        <FormattedMessage id="admin.workspace.roleModal.permissionMatrix.customizePermissionsForEachResourceBelow" />
      </Text>
    </div>
  );
};
