"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useCallback, useMemo } from "react";
import { useWatch } from "react-hook-form";
import { Input, Tag, Flex, Tooltip, Divider } from "antd";
import {
  LuLockKeyhole as LockOutlined,
  LuPencil as EditOutlined,
  LuEye as EyeOutlined,
  LuPlus as PlusOutlined,
  LuCircleHelp as InfoCircleOutlined,
} from "react-icons/lu";
import { createStyles } from "antd-style";
import { FormattedMessage, useIntl } from "react-intl";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { IdentityFields } from "@/shared/components/identity-fields";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { InfoNote } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { PermissionMatrix, PermissionPresets } from "./components";
import {
  buildPermissionCategories,
  getAllResourceNames,
  getDefaultPermissions,
  PERMISSION_PRESETS,
} from "./constants";
import { createRoleSchema, type RoleFormValues } from "./schema";
import { toApiPermissions, fromApiPermissions, type FormPermission } from "./types";
import type { IRoleModalPayload } from "../../modals";

const useStyles = createStyles(({ token }) => ({
  labelHint: {
    display: "inline-flex",
    alignItems: "center",
    gap: token.marginXS,
  },
  hintIcon: {
    color: token.colorTextSecondary,
  },
}));

export const RoleModal = () => {
  const intl = useIntl();
  const { styles } = useStyles();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IRoleModalPayload;

  const { mode, role, organizationId, domain = "org", availableResources } = typedPayload;
  const isViewMode = mode === "view";
  const isEditMode = mode === "edit";
  const isCreateMode = mode === "create";
  const isSystemRole = role?.isSystem ?? false;
  const isReadOnly = isViewMode || isSystemRole;

  // Build categories and resource names from API data
  const permissionCategories = useMemo(
    () => buildPermissionCategories(availableResources),
    [availableResources],
  );
  const allResourceNames = useMemo(
    () => getAllResourceNames(availableResources),
    [availableResources],
  );

  // Initialize permissions state
  const initialPermissions = useMemo(() => {
    if (role) {
      return fromApiPermissions(role, allResourceNames);
    }
    // For create mode, start with viewer preset
    return (
      PERMISSION_PRESETS.find((p) => p.id === "viewer")?.getPermissions(allResourceNames) ??
      getDefaultPermissions(allResourceNames)
    );
  }, [role, allResourceNames]);

  const schema = useMemo(() => createRoleSchema(isCreateMode), [isCreateMode]);

  const { form, errors, frameProps } = useModalForm<RoleFormValues>({
    schema,
    defaultValues: {
      displayName: role?.displayName ?? "",
      name: role?.name ?? "",
      description: role?.description ?? "",
      permissions: initialPermissions,
    },
    submitKind: isCreateMode ? "create" : "save",
    onSubmit: async (values) => {
      if (isViewMode) {
        return;
      }

      const apiPermissions = toApiPermissions(values.permissions);

      if (isCreateMode && typedPayload.onCreate) {
        return typedPayload.onCreate({
          name: values.name,
          displayName: values.displayName,
          description: values.description || undefined,
          permissions: apiPermissions,
          organizationId,
          domain,
        });
      }
      if (isEditMode && typedPayload.onUpdate) {
        return typedPayload.onUpdate({
          displayName: values.displayName,
          description: values.description || undefined,
          permissions: apiPermissions,
        });
      }
    },
    successMessage: {
      id: isCreateMode
        ? "admin.workspace.roleModal.roleCreated"
        : "admin.workspace.roleModal.roleUpdated",
      values: (values) => ({ name: values.displayName }),
    },
  });

  const permissions = useWatch({ control: form.control, name: "permissions" }) as FormPermission[];

  const handlePermissionsChange = useCallback(
    (newPermissions: FormPermission[]) => {
      form.setValue("permissions", newPermissions, { shouldDirty: true });
    },
    [form],
  );

  const getModeIcon = () => {
    if (isViewMode) {
      return <EyeOutlined />;
    }
    if (isEditMode) {
      return <EditOutlined />;
    }
    return <PlusOutlined />;
  };

  const getModeTitle = () => {
    if (isViewMode) {
      return intl.formatMessage(
        { id: "admin.workspace.roleModal.viewRoleTitle" },
        { name: role?.displayName },
      );
    }
    if (isEditMode) {
      return intl.formatMessage(
        { id: "admin.workspace.roleModal.editRoleTitle" },
        { name: role?.displayName },
      );
    }
    return intl.formatMessage({ id: "admin.workspace.roleModal.createRoleTitle" });
  };

  const getModeTag = () => {
    if (isSystemRole) {
      return (
        <Tag variant="outlined" color="purple" icon={<LockOutlined />}>
          <FormattedMessage id="admin.workspace.roleModal.systemRole" />
        </Tag>
      );
    }
    if (isViewMode) {
      return (
        <Tag variant="outlined" color="blue">
          <FormattedMessage id="admin.workspace.roleModal.viewOnly" />
        </Tag>
      );
    }
    if (isEditMode) {
      return (
        <Tag variant="outlined" color="orange">
          <FormattedMessage id="admin.workspace.roleModal.editing" />
        </Tag>
      );
    }
    return (
      <Tag variant="outlined" color="green">
        <FormattedMessage id="admin.workspace.roleModal.new" />
      </Tag>
    );
  };

  const hintLabel = (labelId: string, hintId: string) => (
    <span className={styles.labelHint}>
      <FormattedMessage id={labelId} />
      <Tooltip title={intl.formatMessage({ id: hintId })}>
        <InfoCircleOutlined className={styles.hintIcon} />
      </Tooltip>
    </span>
  );

  return (
    <ModalFrame
      title={
        <Flex align="center" gap={8}>
          {getModeIcon()}
          <span>{getModeTitle()}</span>
        </Flex>
      }
      rawTitle
      headerExtra={getModeTag()}
      {...frameProps}
      submit={isReadOnly ? null : frameProps.submit}
    >
      <Flex vertical gap={12}>
        <FormErrorBanner transport={errors.transport} global={errors.global} />
        {isSystemRole && (
          <InfoNote>
            <FormattedMessage id="admin.workspace.roleModal.thisIsASystemDefinedRoleAndCannotBeModi" />
          </InfoNote>
        )}

        <Section title={intl.formatMessage({ id: "admin.workspace.roleModal.roleDetails" })}>
          <FormStack>
            {isCreateMode ? (
              <IdentityFields
                control={form.control}
                nameField="displayName"
                handleField="name"
                kind="handle"
                nameLabel={hintLabel(
                  "admin.workspace.roleModal.displayName",
                  "admin.workspace.roleModal.theNameShownToUsersInTheInterface",
                )}
                namePlaceholder={intl.formatMessage({
                  id: "admin.workspace.roleModal.eGStoreManager.nameExample",
                })}
                handleLabel={intl.formatMessage({ id: "admin.workspace.roleModal.roleIdentifier" })}
                handleTooltip={intl.formatMessage({
                  id: "admin.workspace.roleModal.uniqueIdentifierUsedInTheSystemAutoGenera",
                })}
                handlePlaceholder={intl.formatMessage({
                  id: "admin.workspace.roleModal.eGStoreManager.codeExample",
                })}
              />
            ) : (
              <RhfField
                control={form.control}
                name="displayName"
                required
                label={hintLabel(
                  "admin.workspace.roleModal.displayName",
                  "admin.workspace.roleModal.theNameShownToUsersInTheInterface",
                )}
              >
                {({ field, status }) => (
                  <Input
                    {...field}
                    status={status}
                    disabled={isReadOnly}
                    placeholder={intl.formatMessage({
                      id: "admin.workspace.roleModal.eGStoreManager.nameExample",
                    })}
                  />
                )}
              </RhfField>
            )}

            <RhfField
              control={form.control}
              name="description"
              required
              label={hintLabel(
                "admin.workspace.roleModal.description",
                "admin.workspace.roleModal.explainThePurposeOfThisRoleAndWhoShould",
              )}
            >
              {({ field, status }) => (
                <Input.TextArea
                  {...field}
                  status={status}
                  rows={2}
                  disabled={isReadOnly}
                  showCount
                  maxLength={200}
                  placeholder={intl.formatMessage({
                    id: "admin.workspace.roleModal.describeWhatThisRoleIsFor",
                  })}
                />
              )}
            </RhfField>
          </FormStack>
        </Section>

        <Section
          title={intl.formatMessage({ id: "admin.workspace.roleModal.permissions" })}
          description={intl.formatMessage({
            id: "admin.workspace.roleModal.defineWhatActionsUsersWithThisRoleCanPer",
          })}
        >
          {!isReadOnly && (
            <>
              <PermissionPresets
                resources={allResourceNames}
                permissions={permissions}
                onChange={handlePermissionsChange}
                disabled={isReadOnly}
              />
              <Divider />
            </>
          )}
          <PermissionMatrix
            categories={permissionCategories}
            permissions={permissions}
            onChange={handlePermissionsChange}
            disabled={isReadOnly}
          />
        </Section>
      </Flex>
    </ModalFrame>
  );
};
