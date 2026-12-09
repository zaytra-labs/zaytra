"use client";

import { Controller, type UseFormReturn } from "react-hook-form";
import { Button, Input, Typography, Checkbox, Flex } from "antd";
import { LuLockKeyhole as LockOutlined } from "react-icons/lu";
import { createStyles } from "antd-style";
import Link from "next/link";
import { RhfField } from "@/ui-kit/rhf-field";
import type { SignInFormValues } from "../../schemas/sign-in.schema";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  card: {
    backgroundColor: token.colorBgContainer,
    borderRadius: token.borderRadiusLG,
    padding: token.paddingLG,
    boxShadow: token.boxShadowTertiary,
  },
  header: {
    textAlign: "center" as const,
    marginBottom: token.marginXL,
  },
  title: {
    marginBottom: token.marginXS,
  },
  subtitle: {
    color: token.colorTextSecondary,
  },
  formItem: {
    marginBottom: token.marginMD,
  },
  options: {
    marginBottom: token.marginMD,
  },
  submitButton: {
    width: "100%",
    marginTop: token.marginSM,
  },
  footer: {
    textAlign: "center" as const,
    marginTop: token.marginLG,
  },
  link: {
    color: token.colorPrimary,
    "&:hover": {
      color: token.colorPrimaryHover,
    },
  },
}));

interface SignInFormProps {
  form: UseFormReturn<SignInFormValues>;
  onSubmit: (values: SignInFormValues) => Promise<void>;
  loading: boolean;
}

/**
 * Sign-in form presentation component.
 * Handles form rendering and validation display.
 */
export function SignInForm({ form, onSubmit, loading }: SignInFormProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const { control, handleSubmit } = form;

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <Typography.Title level={3} className={styles.title}>
          <FormattedMessage id="admin.auth.signIn.signInForm.signIn" />
        </Typography.Title>
        <Typography.Text className={styles.subtitle}>
          <FormattedMessage id="admin.auth.signIn.signInForm.welcomeBackToZaytra" />
        </Typography.Text>
      </div>

      <form onSubmit={handleSubmit(onSubmit)}>
        <RhfField
          className={styles.formItem}
          control={control}
          name="email"
          label={<FormattedMessage id="admin.auth.signIn.signInForm.email" />}
          layout="vertical"
          required
        >
          {({ field, status }) => (
            <Input
              {...field}
              data-testid="sign-in-email-input"
              placeholder={adminIntl.formatMessage({
                id: "admin.auth.signIn.signInForm.emailExampleCom",
              })}
              autoComplete="email"
              size="large"
              status={status}
            />
          )}
        </RhfField>

        <RhfField
          className={styles.formItem}
          control={control}
          name="password"
          label={<FormattedMessage id="admin.auth.signIn.signInForm.password" />}
          layout="vertical"
          required
        >
          {({ field, status }) => (
            <Input.Password
              {...field}
              data-testid="sign-in-password-input"
              prefix={<LockOutlined />}
              placeholder={adminIntl.formatMessage({
                id: "admin.auth.signIn.signInForm.enterYourPassword",
              })}
              autoComplete="current-password"
              size="large"
              status={status}
            />
          )}
        </RhfField>

        <Flex justify="space-between" align="center" className={styles.options}>
          <Controller
            name="rememberMe"
            control={control}
            render={({ field: { value, onChange, ...field } }) => (
              <Checkbox {...field} checked={value} onChange={(e) => onChange(e.target.checked)}>
                <FormattedMessage id="admin.auth.signIn.signInForm.rememberMe" />
              </Checkbox>
            )}
          />
          {/* Forgot password link - to be implemented in future phase */}
          {/* <Link href="/forgot-password" className={styles.link}>
            Forgot password?
          </Link> */}
        </Flex>

        <Button
          data-testid="sign-in-submit-button"
          type="primary"
          htmlType="submit"
          size="large"
          loading={loading}
          className={styles.submitButton}
        >
          <FormattedMessage id="admin.auth.signIn.signInForm.signIn" />
        </Button>
      </form>

      <Flex className={styles.footer} justify="center" gap={4}>
        <Typography.Text>
          <FormattedMessage id="admin.auth.signIn.signInForm.donTHaveAnAccount" />
        </Typography.Text>
        <Link href="/sign-up" className={styles.link}>
          <FormattedMessage id="admin.auth.signIn.signInForm.signUp" />
        </Link>
      </Flex>
    </div>
  );
}
