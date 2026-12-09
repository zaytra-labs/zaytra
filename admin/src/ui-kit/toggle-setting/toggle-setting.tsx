"use client";

import { useId, type ReactNode } from "react";
import { Flex, Switch, Typography } from "antd";
import { createStyles } from "antd-style";

const useStyles = createStyles(({ token }) => ({
  root: {
    display: "flex",
    alignItems: "flex-start",
    gap: token.marginSM,
    padding: token.paddingSM,
    background: token.colorBgLayout,
    borderRadius: token.borderRadius,
    cursor: "pointer",
  },
  disabled: {
    cursor: "not-allowed",
  },
  switch: {
    flexShrink: 0,
    marginTop: 2,
  },
}));

export interface ToggleSettingProps {
  title: ReactNode;
  description: ReactNode;
  checked: boolean;
  onChange: (checked: boolean) => void;
  ariaLabel: string;
  className?: string;
  disabled?: boolean;
  testId?: string;
}

export function ToggleSetting({
  title,
  description,
  checked,
  onChange,
  ariaLabel,
  className,
  disabled = false,
  testId,
}: ToggleSettingProps) {
  const { styles, cx } = useStyles();
  const switchId = useId();

  return (
    <label htmlFor={switchId} className={cx(styles.root, disabled && styles.disabled, className)}>
      <Switch
        id={switchId}
        aria-label={ariaLabel}
        checked={checked}
        className={styles.switch}
        disabled={disabled}
        onChange={onChange}
        data-testid={testId}
      />
      <Flex vertical>
        <Typography.Text strong>{title}</Typography.Text>
        <Typography.Text type="secondary">{description}</Typography.Text>
      </Flex>
    </label>
  );
}
