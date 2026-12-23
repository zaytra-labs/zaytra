/**
 * @e2eScope Projects
 * @e2e UI-prjc — Create a project from the organization page
 * @e2e UI-prjv — Explain every refused project up to the project limit
 */
"use client";

import { useIntl } from "react-intl";
import { Section } from "zaytra/admin";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { IdentityFields } from "@/shared/components/identity-fields";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import type { ICreateProjectModalPayload } from "../../modals";
import { projectIdentitySchema, type ProjectIdentity } from "../../project-identity";

export const CreateProjectModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const { onCreate } = payload as ICreateProjectModalPayload;
  const { form, errors, frameProps } = useModalForm<ProjectIdentity>({
    schema: projectIdentitySchema,
    defaultValues: { displayName: "", name: "" },
    submitKind: "create",
    onSubmit: (values) => onCreate?.(values),
  });

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.workspace.createProjectModal.createProject" })}
      {...frameProps}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section>
        <IdentityFields
          control={form.control}
          nameField="displayName"
          handleField="name"
          columns={1}
          autoFocus
        />
      </Section>
    </ModalFrame>
  );
};
