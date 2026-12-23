/**
 * @e2eScope Members
 * @e2e UI-role — Create, edit and delete a custom role with a permission preset
 * @e2e UI-rlvw — Show a system role without the controls to change it
 * @e2e UI-rlvl — Require valid names and at least one permission
 */
"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useMemo } from "react";
import { LuLockKeyhole as LockOutlined } from "react-icons/lu";
import { FormattedMessage, useIntl } from "react-intl";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { IdentityFields } from "@/shared/components/identity-fields";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { InfoNote, Badge, Section, Textarea } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { PermissionMatrix, PermissionPresets } from "./components";
import { getAllResourceNames, getDefaultPermissions, PERMISSION_PRESETS } from "./constants";
import { createRoleSchema, type RoleFormValues } from "./schema";
import { toApiPermissions, fromApiPermissions, type FormPermission } from "./types";
import type { IRoleModalPayload } from "../../modals";

export const RoleModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IRoleModalPayload;

  const { mode, role, organizationId, domain = "org", availableResources } = typedPayload;
  const isViewMode = mode === "view";
  const isEditMode = mode === "edit";
  const isCreateMode = mode === "create";
  const isSystemRole = role?.isSystem ?? false;
  const isReadOnly = isViewMode || isSystemRole;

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
      PERMISSION_PRESETS.find((p) => p.id === "viewer")?.getPermissions?.(allResourceNames) ??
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

  const badges = isCreateMode ? (
    <Badge variant="secondary">
      <FormattedMessage id="admin.workspace.roleModal.new" />
    </Badge>
  ) : (
    <>
      <Badge variant={isReadOnly ? "outline" : "secondary"}>
        <FormattedMessage
          id={
            isReadOnly ? "admin.workspace.roleModal.viewOnly" : "admin.workspace.roleModal.editing"
          }
        />
      </Badge>
      {isSystemRole ? (
        <Badge variant="outline">
          <FormattedMessage id="admin.workspace.roleModal.systemRole" />
        </Badge>
      ) : null}
    </>
  );

  return (
    <ModalFrame
      title={getModeTitle()}
      titleExtra={badges}
      {...frameProps}
      submit={isReadOnly ? null : frameProps.submit}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      {isSystemRole && (
        <InfoNote icon={<LockOutlined aria-hidden />}>
          <FormattedMessage id="admin.workspace.roleModal.thisIsASystemDefinedRoleAndCannotBeModi" />
        </InfoNote>
      )}

      <Section title={intl.formatMessage({ id: "admin.workspace.roleModal.roleDetails" })}>
        <FormStack>
          <IdentityFields
            control={form.control}
            nameField="displayName"
            handleField="name"
            kind="handle"
            initiallyManual={!isCreateMode}
            disabled={isReadOnly}
            handleDisabled={!isCreateMode}
            nameLabel={intl.formatMessage({ id: "admin.workspace.roleModal.displayName" })}
            nameHelp={intl.formatMessage({
              id: "admin.workspace.roleModal.theNameShownToUsersInTheInterface",
            })}
            namePlaceholder={intl.formatMessage({
              id: "admin.workspace.roleModal.eGStoreManager.nameExample",
            })}
            handleLabel={intl.formatMessage({ id: "admin.workspace.roleModal.roleIdentifier" })}
            handleHelp={intl.formatMessage({
              id: "admin.workspace.roleModal.uniqueIdentifierUsedInTheSystemAutoGenera",
            })}
            handlePlaceholder={intl.formatMessage({
              id: "admin.workspace.roleModal.eGStoreManager.codeExample",
            })}
          />
          <RhfField
            control={form.control}
            name="description"
            required
            label={intl.formatMessage({ id: "admin.workspace.roleModal.description" })}
            help={intl.formatMessage({
              id: "admin.workspace.roleModal.explainThePurposeOfThisRoleAndWhoShould",
            })}
          >
            {({ field, status }) => (
              <Textarea
                aria-invalid={status === "error" || undefined}
                {...field}
                rows={2}
                disabled={isReadOnly}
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
        <RhfField control={form.control} name="permissions" group>
          {({ field }) => (
            <div className="flex flex-col gap-4">
              <PermissionPresets
                resources={allResourceNames}
                permissions={field.value as FormPermission[]}
                onChange={field.onChange}
                disabled={isReadOnly}
              />
              <PermissionMatrix
                resources={availableResources}
                permissions={field.value as FormPermission[]}
                onChange={field.onChange}
                disabled={isReadOnly}
              />
            </div>
          )}
        </RhfField>
      </Section>
    </ModalFrame>
  );
};
