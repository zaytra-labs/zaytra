"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useMemo } from "react";
import { FormattedMessage, useIntl } from "react-intl";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { asAuthError } from "@/domains/auth/client";
import { describeAuthError } from "@/domains/auth/components/auth-issue";
import { InfoNote, useToast, Text, Section, Input, PasswordInput } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { useUpdateEmail } from "../../hooks";
import type { IChangeEmailModalPayload } from "../../modals";
import { createChangeEmailSchema, type ChangeEmailFormValues } from "./schema";

export const ChangeEmailModal = () => {
  const intl = useIntl();
  const { payload } = useModalStackContext();
  const toast = useToast();
  const { currentEmail, onChange } = payload as IChangeEmailModalPayload;
  const { updateEmail } = useUpdateEmail();
  const schema = useMemo(() => createChangeEmailSchema(currentEmail), [currentEmail]);

  const { form, errors, frameProps } = useModalForm<ChangeEmailFormValues>({
    schema,
    defaultValues: { newEmail: "", currentPassword: "" },
    onSubmit: async (values) => {
      try {
        const result = await updateEmail(values.newEmail, values.currentPassword);
        if (result.status === "verification_required") {
          toast.info("admin.auth.session.emailPending");
        } else {
          toast.success("admin.auth.session.emailChanged");
        }
        onChange?.();
      } catch (error) {
        return { userErrors: [{ message: describeAuthError(intl, asAuthError(error)) }] };
      }
    },
  });

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.profile.changeEmailModal.changeEmailAddress" })}
      {...frameProps}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section>
        <FormStack>
          <div>
            <Text tone="secondary">
              <FormattedMessage id="admin.profile.changeEmailModal.currentEmail" />{" "}
            </Text>
            <Text strong>{currentEmail}</Text>
          </div>

          <RhfField
            control={form.control}
            name="newEmail"
            required
            label={intl.formatMessage({ id: "admin.profile.changeEmailModal.newEmailAddress" })}
          >
            {({ field, status }) => (
              <Input
                aria-invalid={status === "error" || undefined}
                {...field}
                autoFocus
                placeholder={intl.formatMessage({
                  id: "admin.profile.changeEmailModal.enterNewEmailAddress",
                })}
              />
            )}
          </RhfField>

          <RhfField
            control={form.control}
            name="currentPassword"
            required
            label={intl.formatMessage({ id: "admin.profile.changePasswordModal.currentPassword" })}
          >
            {({ field, status }) => (
              <PasswordInput
                aria-invalid={status === "error" || undefined}
                {...field}
                autoComplete="current-password"
                placeholder={intl.formatMessage({
                  id: "admin.profile.changePasswordModal.enterCurrentPassword",
                })}
              />
            )}
          </RhfField>

          <InfoNote>
            <FormattedMessage id="admin.profile.changeEmailModal.passwordConfirmationNotice" />
          </InfoNote>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
