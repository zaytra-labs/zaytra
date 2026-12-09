"use client";

import { useMemo, type ReactNode } from "react";
import { Typography, Progress, Flex, theme } from "antd";
import { LuCheck as CheckOutlined, LuX as CloseOutlined } from "react-icons/lu";
import { createStyles } from "antd-style";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  container: {
    marginTop: token.marginSM,
    marginBottom: token.marginMD,
  },
  header: {
    marginBottom: token.marginXS,
  },
  label: {
    fontSize: token.fontSizeSM,
  },
  requirements: {
    listStyle: "none",
    padding: 0,
    margin: `${token.marginSM}px 0 0 0`,
  },
  requirement: {
    display: "flex",
    alignItems: "center",
    gap: token.marginXS,
    marginBottom: token.marginXS / 2,
    fontSize: token.fontSizeSM,
  },
  iconMet: {
    color: token.colorSuccess,
    fontSize: token.fontSizeSM,
  },
  iconUnmet: {
    color: token.colorTextQuaternary,
    fontSize: token.fontSizeSM,
  },
  textMet: {
    color: token.colorText,
  },
  textUnmet: {
    color: token.colorTextSecondary,
  },
}));

interface PasswordStrengthProps {
  password: string;
  showRequirements?: boolean;
}

interface Requirement {
  label: ReactNode;
  test: (password: string) => boolean;
}

const REQUIREMENTS: Requirement[] = [
  {
    label: <FormattedMessage id="admin.auth.signUp.passwordStrength.atLeast8Characters" />,
    test: (p) => p.length >= 8,
  },
  {
    label: <FormattedMessage id="admin.auth.signUp.passwordStrength.containsUppercaseLetter" />,
    test: (p) => /[A-Z]/.test(p),
  },
  {
    label: <FormattedMessage id="admin.auth.signUp.passwordStrength.containsLowercaseLetter" />,
    test: (p) => /[a-z]/.test(p),
  },
  {
    label: <FormattedMessage id="admin.auth.signUp.passwordStrength.containsANumber" />,
    test: (p) => /[0-9]/.test(p),
  },
  {
    label: <FormattedMessage id="admin.auth.signUp.passwordStrength.containsSpecialCharacter" />,
    test: (p) => /[!@#$%^&*(),.?":{}|<>]/.test(p),
  },
];

/**
 * Password strength indicator component.
 * Shows a progress bar and optional requirements list.
 */
export function PasswordStrength({ password, showRequirements = true }: PasswordStrengthProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const { token } = theme.useToken();

  const { score, requirements } = useMemo(() => {
    const reqs = REQUIREMENTS.map((req) => ({
      ...req,
      met: req.test(password),
    }));
    const metCount = reqs.filter((r) => r.met).length;
    return {
      score: (metCount / REQUIREMENTS.length) * 100,
      requirements: reqs,
    };
  }, [password]);

  const strengthLevel = useMemo(() => {
    if (score === 0) {
      return { label: "", color: token.colorBorder };
    }
    if (score <= 40) {
      return {
        label: adminIntl.formatMessage({
          id: "admin.auth.signUp.passwordStrength.weak",
        }),
        color: token.colorError,
      };
    }
    if (score <= 60) {
      return {
        label: adminIntl.formatMessage({
          id: "admin.auth.signUp.passwordStrength.fair",
        }),
        color: token.colorWarning,
      };
    }
    if (score <= 80) {
      return {
        label: adminIntl.formatMessage({
          id: "admin.auth.signUp.passwordStrength.good",
        }),
        color: token.colorInfo,
      };
    }
    return {
      label: adminIntl.formatMessage({
        id: "admin.auth.signUp.passwordStrength.strong",
      }),
      color: token.colorSuccess,
    };
  }, [score, token, adminIntl]);

  return (
    <div className={styles.container}>
      {password && (
        <>
          <Flex justify="space-between" align="center" className={styles.header}>
            <Typography.Text type="secondary" className={styles.label}>
              <FormattedMessage id="admin.auth.signUp.passwordStrength.passwordStrength" />
            </Typography.Text>
            <Typography.Text style={{ color: strengthLevel.color }}>
              {strengthLevel.label}
            </Typography.Text>
          </Flex>

          <Progress
            percent={score}
            showInfo={false}
            strokeColor={strengthLevel.color}
            size="small"
          />
        </>
      )}

      {showRequirements && (
        <ul className={styles.requirements}>
          {requirements.map((req, index) => (
            <li key={index} className={styles.requirement}>
              {req.met ? (
                <CheckOutlined className={styles.iconMet} />
              ) : (
                <CloseOutlined className={styles.iconUnmet} />
              )}
              <Typography.Text className={req.met ? styles.textMet : styles.textUnmet}>
                {req.label}
              </Typography.Text>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
