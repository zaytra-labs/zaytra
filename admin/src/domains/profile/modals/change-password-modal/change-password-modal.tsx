"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { Input } from "antd";
import { createStyles } from "antd-style";
import { useIntl } from "react-intl";
import { useWatch } from "react-hook-form";
import { LuCheck as CheckOutlined, LuX as CloseOutlined } from "react-icons/lu";
import { ModalFrame, useModalForm } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section } from "zaytra/admin";
import { useUpdatePassword } from "../../hooks";
import {
  changePasswordSchema,
  hasDigit,
  hasMinLength,
  hasMixedCase,
  type ChangePasswordFormValues,
} from "./schema";

const useStyles = createStyles(({ token }) => ({
  requirements: {
    marginTop: token.marginSM,
  },
  requirement: {
    display: "flex",
    alignItems: "center",
    gap: token.marginXS,
    fontSize: token.fontSizeSM,
    marginBottom: 4,
  },
  requirementMet: {
    color: token.colorSuccess,
  },
  requirementNotMet: {
    color: token.colorTextSecondary,
  },
}));

export const ChangePasswordModal = () => {
  const intl = useIntl();
  const { styles, cx } = useStyles();
  const { updatePassword } = useUpdatePassword();

  const { form, errors, frameProps } = useModalForm<ChangePasswordFormValues>({
    schema: changePasswordSchema,
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    successMessage: "admin.profile.changePasswordModal.passwordUpdatedSuccessfully",
    onSubmit: async (values) => {
      const { userErrors } = await updatePassword(values.currentPassword, values.newPassword);
      return { userErrors };
    },
  });

  const newPassword = useWatch({ control: form.control, name: "newPassword" });

  const requirements = [
    {
      label: intl.formatMessage({ id: "admin.profile.changePasswordModal.atLeast8Characters" }),
      met: hasMinLength(newPassword),
    },
    {
      label: intl.formatMessage({
        id: "admin.profile.changePasswordModal.containsUppercaseAndLowercase",
      }),
      met: hasMixedCase(newPassword),
    },
    {
      label: intl.formatMessage({ id: "admin.profile.changePasswordModal.containsANumber" }),
      met: hasDigit(newPassword),
    },
  ];
  const allRequirementsMet = requirements.every((requirement) => requirement.met);

  return (
    <ModalFrame
      title={intl.formatMessage({ id: "admin.profile.changePasswordModal.changePassword" })}
      {...frameProps}
      submit={{ ...frameProps.submit, disabled: !allRequirementsMet }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section title={intl.formatMessage({ id: "admin.profile.changePasswordModal.password" })}>
        <FormStack>
          <RhfField
            control={form.control}
            name="currentPassword"
            required
            label={intl.formatMessage({ id: "admin.profile.changePasswordModal.currentPassword" })}
          >
            {({ field, status }) => (
              <Input.Password
                autoComplete="current-password"
                {...field}
                autoFocus
                status={status}
                placeholder={intl.formatMessage({
                  id: "admin.profile.changePasswordModal.enterCurrentPassword",
                })}
              />
            )}
          </RhfField>

          <RhfField
            control={form.control}
            name="newPassword"
            required
            label={intl.formatMessage({ id: "admin.profile.changePasswordModal.newPassword" })}
          >
            {({ field, status }) => (
              <Input.Password
                autoComplete="new-password"
                {...field}
                status={status}
                placeholder={intl.formatMessage({
                  id: "admin.profile.changePasswordModal.enterNewPassword",
                })}
              />
            )}
          </RhfField>
          <div className={styles.requirements}>
            {requirements.map((requirement) => (
              <div
                key={requirement.label}
                className={cx(
                  styles.requirement,
                  requirement.met ? styles.requirementMet : styles.requirementNotMet,
                )}
              >
                {requirement.met ? <CheckOutlined /> : <CloseOutlined />}
                <span>{requirement.label}</span>
              </div>
            ))}
          </div>

          <RhfField
            control={form.control}
            name="confirmPassword"
            required
            label={intl.formatMessage({
              id: "admin.profile.changePasswordModal.confirmNewPassword.label",
            })}
          >
            {({ field, status }) => (
              <Input.Password
                autoComplete="new-password"
                {...field}
                status={status}
                placeholder={intl.formatMessage({
                  id: "admin.profile.changePasswordModal.confirmNewPassword.placeholder",
                })}
              />
            )}
          </RhfField>
        </FormStack>
      </Section>
    </ModalFrame>
  );
};
