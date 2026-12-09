"use client";

import type { ReactNode } from "react";
import { Typography } from "antd";
import { createStyles } from "antd-style";
import { LuInfo } from "react-icons/lu";

const useStyles = createStyles(({ token }) => ({
  root: {
    display: "flex",
    alignItems: "flex-start",
    gap: token.marginXS,
    padding: `${token.paddingXS}px ${token.paddingSM}px`,
    borderRadius: token.borderRadius,
    background: token.colorFillQuaternary,
    border: `1px solid ${token.colorBorderSecondary}`,
  },
  warning: {
    background: token.colorWarningBg,
    borderColor: token.colorWarningBorder,
  },
  icon: {
    flex: "0 0 auto",
    marginTop: 3,
    color: token.colorTextSecondary,
  },
  text: {
    fontSize: token.fontSizeSM,
    color: token.colorTextSecondary,
  },
}));

export interface ConsequencePanelProps {
  /** Empty content hides the panel, but the live region itself stays in the DOM and announces text changes */
  children?: ReactNode;
  /** `warning` for a choice with irreversible consequences */
  tone?: "default" | "warning";
  className?: string;
  testId?: string;
}

/** Explanation of the consequences of the selected option below `ChoiceField`. */
export function ConsequencePanel({
  children,
  tone = "default",
  className,
  testId,
}: ConsequencePanelProps) {
  const { styles, cx } = useStyles();
  const empty =
    children === undefined || children === null || children === false || children === "";
  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-testid={testId}>
      {empty ? null : (
        <div className={cx(styles.root, tone === "warning" && styles.warning, className)}>
          <LuInfo className={styles.icon} aria-hidden />
          <Typography.Text className={styles.text}>{children}</Typography.Text>
        </div>
      )}
    </div>
  );
}
