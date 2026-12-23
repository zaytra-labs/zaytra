"use client";

import { useIntl } from "react-intl";
import { Section } from "zaytra/admin";
import { projectIdentitySchema, type ProjectIdentity } from "@/domains/workspace/project-identity";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { usePathParams } from "@/registry";
import { IdentityFields } from "@/shared/components/identity-fields";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { useUpdateGeneralSettings } from "../../hooks";
import type { EditProjectSettingsModalPayload } from "../../modals";

export const ProjectSettingsModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const { project, onSaved } = payload as EditProjectSettingsModalPayload;
  const pathParams = usePathParams();
  const { updateProject } = useUpdateGeneralSettings();
  const { form, errors, frameProps } = useModalForm<ProjectIdentity>({
    schema: projectIdentitySchema,
    defaultValues: { name: project.name, displayName: project.displayName },
    successMessage: "admin.system.projectSettings.informationUpdated",
    fieldMap: {
      "operations.identity.name": "name",
      "operations.identity.displayName": "displayName",
    },
    onSubmit: async (identity) => {
      const orgName = pathParams.getParam("orgName");
      const result = await updateProject({ projectId: project.id, operations: { identity } });
      if (result.userErrors.length) {
        return { userErrors: result.userErrors };
      }
      if (!result.data) {
        throw new Error(intl.formatMessage({ id: "admin.system.generalSettings.identity.failed" }));
      }
      if (orgName && result.data.name !== project.name) {
        // A new route needs a fresh signed context and Apollo cache for the new slug.
        return {
          redirectTo: `/${encodeURIComponent(orgName)}/${result.data.name}/system/settings/general`,
        };
      }
      await onSaved?.();
    },
  });
  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.system.generalSettings.identity.edit" })}
      {...frameProps}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section>
        <IdentityFields
          control={form.control}
          nameField="displayName"
          handleField="name"
          autoHandle={false}
          columns={1}
          autoFocus
          handleHelp={intl.formatMessage({
            id: "admin.system.generalSettings.identity.handleHint",
          })}
        />
      </Section>
    </ModalFrame>
  );
};
