import {
  LuEye as EyeOutlined,
  LuPencil as EditOutlined,
  LuShield as SafetyOutlined,
} from "react-icons/lu";
import { Action } from "@/graphql/types";
import type { ApiResourceDefinition } from "@/graphql/types";
import type {
  IPermissionCategory,
  IPermissionLevel,
  IPermissionPreset,
  FormPermission,
} from "./types";
import { FormattedMessage } from "react-intl";

/**
 * Build single permission category from API resources.
 */
export function buildPermissionCategories(
  apiResources: ApiResourceDefinition[],
): IPermissionCategory[] {
  return [
    {
      id: "permissions",
      label: <FormattedMessage id="admin.workspace.roleModal.constants.permissions" />,
      description: (
        <FormattedMessage id="admin.workspace.roleModal.constants.resourceAccessPermissions" />
      ),
      resources: apiResources,
    },
  ];
}

/**
 * Get all resource names from API resources
 */
export function getAllResourceNames(apiResources: ApiResourceDefinition[]): string[] {
  return apiResources.map((r) => r.name);
}

/**
 * Permission levels with hierarchy
 * Admin > Write > Read
 */
export const PERMISSION_LEVELS: IPermissionLevel[] = [
  {
    action: Action.Read,
    label: "admin.workspace.roleModal.constants.view",
    description: "admin.workspace.roleModal.constants.canViewDataOnly",
    color: "blue",
  },
  {
    action: Action.Write,
    label: "admin.workspace.roleModal.constants.edit",
    description: "admin.workspace.roleModal.constants.canViewAndModifyData",
    color: "orange",
  },
  {
    action: Action.Admin,
    label: "admin.workspace.roleModal.constants.admin",
    description: "admin.workspace.roleModal.constants.fullControlIncludingDeleteAndSettings",
    color: "red",
  },
];

/**
 * Quick permission presets for common role configurations
 */
export const PERMISSION_PRESETS: IPermissionPreset[] = [
  {
    id: "viewer",
    label: <FormattedMessage id="admin.workspace.roleModal.constants.viewer" />,
    description: (
      <FormattedMessage id="admin.workspace.roleModal.constants.readOnlyAccessToAllResources" />
    ),
    icon: <EyeOutlined />,
    getPermissions: (resources) => resources.map((resource) => ({ resource, action: Action.Read })),
  },
  {
    id: "editor",
    label: <FormattedMessage id="admin.workspace.roleModal.constants.editor" />,
    description: (
      <FormattedMessage id="admin.workspace.roleModal.constants.canViewAndEditButNotDeleteOrManageSetti" />
    ),
    icon: <EditOutlined />,
    getPermissions: (resources) =>
      resources.map((resource) => ({ resource, action: Action.Write })),
  },
  {
    id: "admin",
    label: <FormattedMessage id="admin.workspace.roleModal.constants.administrator" />,
    description: (
      <FormattedMessage id="admin.workspace.roleModal.constants.fullAccessToAllResources" />
    ),
    icon: <SafetyOutlined />,
    getPermissions: (resources) =>
      resources.map((resource) => ({ resource, action: Action.Admin })),
  },
  {
    id: "custom",
    label: <FormattedMessage id="admin.workspace.roleModal.constants.custom" />,
    description: (
      <FormattedMessage id="admin.workspace.roleModal.constants.configurePermissionsIndividually" />
    ),
    icon: null,
    getPermissions: () => [], // No preset - keeps current
  },
];

/**
 * Get default empty permissions for resources
 */
export function getDefaultPermissions(resources: string[]): FormPermission[] {
  return resources.map((resource) => ({ resource, action: null }));
}

/**
 * Detect which preset matches current permissions
 */
export function detectPreset(permissions: FormPermission[]): string {
  const hasAny = permissions.some((p) => p.action !== null);
  if (!hasAny) {
    return "custom";
  }

  const allAdmin = permissions.every((p) => p.action === Action.Admin);
  const allWrite = permissions.every((p) => p.action === Action.Write);
  const allRead = permissions.every((p) => p.action === Action.Read);

  if (allAdmin) {
    return "admin";
  }
  if (allWrite) {
    return "editor";
  }
  if (allRead) {
    return "viewer";
  }
  return "custom";
}
