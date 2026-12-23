"use client";

import { FormStack } from "@/ui-kit/form-stack";
import { useMemo } from "react";
import { useIntl } from "react-intl";
import { useWatch } from "react-hook-form";
import { LuCheck as CheckOutlined, LuX as CloseOutlined } from "react-icons/lu";
import { asAuthError } from "@/domains/auth/client";
import { describeAuthError } from "@/domains/auth/components/auth-issue";
import type { IChangePasswordModalPayload } from "../../modals";
import { ModalFrame, useModalForm, useModalStackContext } from "@/layouts/modals";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { RhfField } from "@/ui-kit/rhf-field";
import { Section, cn, PasswordInput } from "zaytra/admin";
import { PLATFORM_PASSWORD_POLICY } from "@/domains/auth/password-policy";
import { useUpdatePassword } from "../../hooks";
import { createPasswordSchema, type PasswordFormValues } from "./schema";

const styles = {
  requirements: "mt-3",
  requirement: "flex items-center gap-2 text-xs mb-1",
  requirementMet: "text-success",
  requirementNotMet: "text-muted-foreground",
};

export const ChangePasswordModal = () => {
  const intl = useIntl();
  const { action, onChange } = useModalStackContext().payload as IChangePasswordModalPayload;
  const { updatePassword, setPassword } = useUpdatePassword();
  const schema = useMemo(() => createPasswordSchema(action), [action]);

  const { form, errors, frameProps } = useModalForm<PasswordFormValues>({
    schema,
    defaultValues: { currentPassword: "", newPassword: "", confirmPassword: "" },
    successMessage: "admin.profile.changePasswordModal.passwordUpdatedSuccessfully",
    onSubmit: async (values) => {
      try {
        await (action === "set"
          ? setPassword(values.newPassword)
          : updatePassword(values.currentPassword, values.newPassword));
        onChange?.();
      } catch (error) {
        return { userErrors: [{ message: describeAuthError(intl, asAuthError(error)) }] };
      }
    },
  });

  const newPassword = useWatch({ control: form.control, name: "newPassword" });

  const requirements = [
    {
      label: intl.formatMessage(
        { id: "admin.profile.changePasswordModal.passwordLength" },
        PLATFORM_PASSWORD_POLICY,
      ),
      met:
        newPassword.length >= PLATFORM_PASSWORD_POLICY.minLength &&
        newPassword.length <= PLATFORM_PASSWORD_POLICY.maxLength,
    },
  ];
  const allRequirementsMet = requirements.every((requirement) => requirement.met);

  return (
    <ModalFrame
      title={intl.formatMessage({ id: `admin.profile.changePasswordModal.${action}Password` })}
      {...frameProps}
      submit={{ ...frameProps.submit, disabled: !allRequirementsMet }}
    >
      <FormErrorBanner transport={errors.transport} global={errors.global} />
      <Section>
        <FormStack>
          {action === "change" && (
            <RhfField
              control={form.control}
              name="currentPassword"
              required
              label={intl.formatMessage({
                id: "admin.profile.changePasswordModal.currentPassword",
              })}
            >
              {({ field, status }) => (
                <PasswordInput
                  aria-invalid={status === "error" || undefined}
                  autoComplete="current-password"
                  {...field}
                  autoFocus
                  placeholder={intl.formatMessage({
                    id: "admin.profile.changePasswordModal.enterCurrentPassword",
                  })}
                />
              )}
            </RhfField>
          )}

          <RhfField
            control={form.control}
            name="newPassword"
            required
            label={intl.formatMessage({ id: "admin.profile.changePasswordModal.newPassword" })}
          >
            {({ field, status }) => (
              <PasswordInput
                aria-invalid={status === "error" || undefined}
                minLength={PLATFORM_PASSWORD_POLICY.minLength}
                maxLength={PLATFORM_PASSWORD_POLICY.maxLength}
                autoComplete="new-password"
                {...field}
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
                className={cn(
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
              <PasswordInput
                aria-invalid={status === "error" || undefined}
                minLength={PLATFORM_PASSWORD_POLICY.minLength}
                maxLength={PLATFORM_PASSWORD_POLICY.maxLength}
                autoComplete="new-password"
                {...field}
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
