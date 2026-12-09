"use client";

import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { Input, Button } from "antd";
import { createStyles } from "antd-style";
import { FormErrorBanner } from "@/ui-kit/form-error-banner";
import { FormRow } from "zaytra/admin";
import { RhfField } from "@/ui-kit/rhf-field";
import {
  completeProfileSchema,
  type CompleteProfileFormValues,
} from "../../schemas/complete-profile.schema";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  form: {
    display: "flex",
    flexDirection: "column",
    gap: token.marginMD,
  },
  submitButton: {
    marginTop: token.marginSM,
  },
}));

interface CompleteProfileFormProps {
  onSubmit: (values: CompleteProfileFormValues) => Promise<void>;
  isLoading?: boolean;
  /** Server business errors (`userErrors`) */
  globalErrors?: readonly string[];
  /** Transport error: intl key or text */
  transportError?: string | null;
}

/**
 * Form for completing user profile during onboarding.
 * Requires firstName and lastName to proceed.
 */
export function CompleteProfileForm({
  onSubmit,
  isLoading,
  globalErrors,
  transportError,
}: CompleteProfileFormProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();

  const { control, handleSubmit } = useForm<CompleteProfileFormValues>({
    resolver: zodResolver(completeProfileSchema),
    defaultValues: {
      firstName: "",
      lastName: "",
    },
    mode: "onBlur",
  });

  return (
    <form className={styles.form} onSubmit={handleSubmit(onSubmit)}>
      <FormErrorBanner
        transport={transportError}
        global={globalErrors}
        testId="complete-profile-error"
      />

      <FormRow>
        <RhfField
          control={control}
          name="firstName"
          controlId="complete-profile-first-name"
          label={<FormattedMessage id="admin.auth.completeProfile.completeProfileForm.firstName" />}
          required
        >
          {({ field, status }) => (
            <Input
              {...field}
              id="complete-profile-first-name"
              data-testid="complete-profile-first-name-input"
              placeholder={adminIntl.formatMessage({
                id: "admin.auth.completeProfile.completeProfileForm.firstName",
              })}
              size="large"
              status={status}
              disabled={isLoading}
            />
          )}
        </RhfField>

        <RhfField
          control={control}
          name="lastName"
          controlId="complete-profile-last-name"
          label={<FormattedMessage id="admin.auth.completeProfile.completeProfileForm.lastName" />}
          required
        >
          {({ field, status }) => (
            <Input
              {...field}
              id="complete-profile-last-name"
              data-testid="complete-profile-last-name-input"
              placeholder={adminIntl.formatMessage({
                id: "admin.auth.completeProfile.completeProfileForm.lastName",
              })}
              size="large"
              status={status}
              disabled={isLoading}
            />
          )}
        </RhfField>
      </FormRow>

      <Button
        data-testid="complete-profile-submit-button"
        type="primary"
        htmlType="submit"
        size="large"
        block
        loading={isLoading}
        className={styles.submitButton}
      >
        <FormattedMessage id="admin.auth.completeProfile.completeProfileForm.continue" />
      </Button>
    </form>
  );
}
