"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useMemo } from "react";
import { Input, Typography } from "antd";
import { createStyles } from "antd-style";
import { FormattedMessage, useIntl } from "react-intl";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { InfoNote } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { useUpdateEmail } from "../../hooks";
import type { IChangeEmailModalPayload } from "../../modals";
import { createChangeEmailSchema, type ChangeEmailFormValues } from "./schema";

const useStyles = createStyles(({ token }) => ({
  currentEmail: {
    marginBottom: token.marginMD,
  },
  info: {
    marginTop: token.marginMD,
  },
}));

export const ChangeEmailModal = () => {
  const intl = useIntl();
  const { styles } = useStyles();
  const { payload } = useModalStackContext();
  const { currentEmail } = payload as IChangeEmailModalPayload;
  const { updateEmail } = useUpdateEmail();
  const schema = useMemo(() => createChangeEmailSchema(currentEmail), [currentEmail]);

  const { form, errors, frameProps } = useModalForm<ChangeEmailFormValues>({
    schema,
    defaultValues: { newEmail: "", currentPassword: "" },
    onSubmit: async (values) => {
      const { userErrors } = await updateEmail(values.newEmail, values.currentPassword);
      return { userErrors };
    },
    successMessage: {
      id: "admin.profile.changeEmailModal.emailChanged",
      values: (values) => ({ email: values.newEmail }),
    },
  });

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.profile.changeEmailModal.changeEmailAddress" })}
      {...frameProps}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section title={intl.formatMessage({ id: "admin.profile.changeEmailModal.emailAddress" })}>
        <FormStack>
          <div className={styles.currentEmail}>
            <Typography.Text type="secondary">
              <FormattedMessage id="admin.profile.changeEmailModal.currentEmail" />{" "}
            </Typography.Text>
            <Typography.Text strong>{currentEmail}</Typography.Text>
          </div>

          <RhfField
            control={form.control}
            name="newEmail"
            required
            label={intl.formatMessage({ id: "admin.profile.changeEmailModal.newEmailAddress" })}
          >
            {({ field, status }) => (
              <Input
                {...field}
                autoFocus
                status={status}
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
              <Input.Password {...field} status={status} autoComplete="current-password" />
            )}
          </RhfField>

          <InfoNote className={styles.info}>
            <FormattedMessage id="admin.profile.changeEmailModal.passwordConfirmationNotice" />
          </InfoNote>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
