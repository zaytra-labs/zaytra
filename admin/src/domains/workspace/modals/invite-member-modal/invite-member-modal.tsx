"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { Input } from "antd";
import { useIntl } from "react-intl";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { ChoiceField } from "@/ui-kit/choice-field";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { useInviteMember } from "../../hooks";
import type { IInviteMemberModalPayload } from "../../modals";
import { inviteMemberSchema, type InviteMemberFormValues } from "./schema";

export const InviteMemberModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const typedPayload = payload as IInviteMemberModalPayload;
  const { inviteMember } = useInviteMember();

  const { form, errors, frameProps } = useModalForm<InviteMemberFormValues>({
    schema: inviteMemberSchema,
    defaultValues: {
      email: "",
      roleId: typedPayload.roles?.[0]?.id || "",
    },
    submitKind: "create",
    onSubmit: async (values) => {
      const selectedRole = typedPayload.roles?.find((role) => role.id === values.roleId);
      if (!selectedRole) {
        return {
          userErrors: [
            {
              field: ["roleId"],
              message: intl.formatMessage({
                id: "admin.workspace.inviteMemberModal.pleaseSelectARole",
              }),
            },
          ],
        };
      }

      const { userErrors } = await inviteMember(typedPayload.organizationId, values.email, [
        { domain: selectedRole.domain, role: selectedRole.name },
      ]);
      return { userErrors };
    },
    successMessage: {
      id: "admin.workspace.inviteMemberModal.memberAdded",
      values: (values) => ({ email: values.email }),
    },
  });

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.workspace.inviteMemberModal.addTeamMember" })}
      {...frameProps}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section
        title={intl.formatMessage({ id: "admin.workspace.inviteMemberModal.memberDetails" })}
      >
        <FormStack>
          <RhfField
            control={form.control}
            name="email"
            required
            label={intl.formatMessage({ id: "admin.workspace.inviteMemberModal.emailAddress" })}
          >
            {({ field, status }) => (
              <Input
                {...field}
                autoFocus
                status={status}
                placeholder={intl.formatMessage({
                  id: "admin.workspace.inviteMemberModal.emailExampleCom",
                })}
              />
            )}
          </RhfField>

          <RhfField
            control={form.control}
            name="roleId"
            required
            group
            label={intl.formatMessage({ id: "admin.workspace.inviteMemberModal.role" })}
          >
            {({ field }) => (
              <ChoiceField<string>
                variant="list"
                value={field.value}
                onChange={field.onChange}
                ariaLabel={intl.formatMessage({ id: "admin.workspace.inviteMemberModal.role" })}
                options={(typedPayload.roles ?? []).map((role) => ({
                  value: role.id,
                  label: role.displayName,
                  description: role.description,
                }))}
              />
            )}
          </RhfField>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
