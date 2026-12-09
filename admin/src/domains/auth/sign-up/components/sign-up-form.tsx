"use client";

import type { UseFormReturn } from "react-hook-form";
import { Button, Input, Typography, Flex, Popover } from "antd";
import { LuLockKeyhole as LockOutlined, LuCircleHelp as InfoCircleOutlined } from "react-icons/lu";
import { createStyles } from "antd-style";
import Link from "next/link";
import { RhfField } from "@/ui-kit/rhf-field";
import type { SignUpFormValues } from "../../schemas/sign-up.schema";
import { PasswordStrength } from "./password-strength";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  card: {
    backgroundColor: token.colorBgContainer,
    borderRadius: token.borderRadius,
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

interface SignUpFormProps {
  form: UseFormReturn<SignUpFormValues>;
  onSubmit: (values: SignUpFormValues) => Promise<void>;
  loading: boolean;
}

/**
 * Sign-up form presentation component.
 * Includes password strength indicator for better UX.
 */
export function SignUpForm({ form, onSubmit, loading }: SignUpFormProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const { control, handleSubmit, watch } = form;
  const passwordValue = watch("password");

  return (
    <div className={styles.card}>
      <div className={styles.header}>
        <Typography.Title level={3} className={styles.title}>
          <FormattedMessage id="admin.auth.signUp.signUpForm.createAccount" />
        </Typography.Title>
        <Typography.Text className={styles.subtitle}>
          <FormattedMessage id="admin.auth.signUp.signUpForm.joinZaytraToday" />
        </Typography.Text>
      </div>

      <form onSubmit={handleSubmit(onSubmit)}>
        <RhfField
          className={styles.formItem}
          control={control}
          name="email"
          label={<FormattedMessage id="admin.auth.signUp.signUpForm.email" />}
          layout="vertical"
          required
        >
          {({ field, status }) => (
            <Input
              {...field}
              placeholder={adminIntl.formatMessage({
                id: "admin.auth.signUp.signUpForm.emailExampleCom",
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
          label={
            <>
              <FormattedMessage id="admin.auth.signUp.signUpForm.password" />
              <Popover
                content={<PasswordStrength password={passwordValue} showRequirements />}
                trigger="hover"
                placement="right"
              >
                <InfoCircleOutlined style={{ cursor: "help" }} />
              </Popover>
            </>
          }
          layout="vertical"
          required
        >
          {({ field, status }) => (
            <>
              <Input.Password
                {...field}
                prefix={<LockOutlined />}
                placeholder={adminIntl.formatMessage({
                  id: "admin.auth.signUp.signUpForm.createAPassword",
                })}
                autoComplete="new-password"
                size="large"
                status={status}
              />
              <Typography.Text
                type="secondary"
                style={{ fontSize: 12, display: "block", marginTop: 8 }}
              >
                <FormattedMessage id="admin.auth.signUp.signUpForm.use8CharactersWithUppercaseLowercaseNumber" />
              </Typography.Text>
            </>
          )}
        </RhfField>

        <Button
          type="primary"
          htmlType="submit"
          size="large"
          loading={loading}
          className={styles.submitButton}
        >
          <FormattedMessage id="admin.auth.signUp.signUpForm.createAccount" />
        </Button>
      </form>

      <Flex className={styles.footer} justify="center" gap={4}>
        <Typography.Text>
          <FormattedMessage id="admin.auth.signUp.signUpForm.alreadyHaveAnAccount" />
        </Typography.Text>
        <Link href="/sign-in" className={styles.link}>
          <FormattedMessage id="admin.auth.signUp.signUpForm.signIn" />
        </Link>
      </Flex>
    </div>
  );
}
