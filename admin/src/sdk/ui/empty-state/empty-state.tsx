"use client";

import type { ReactNode } from "react";
import { Typography } from "antd";
import { createStyles } from "antd-style";

const useStyles = createStyles(({ token }) => ({
  root: {
    minHeight: 100,
    padding: token.padding,
    display: "flex",
    flexDirection: "column",
    alignItems: "center",
    justifyContent: "center",
    gap: token.marginXS,
    textAlign: "center",
  },
  card: {
    border: `1px dashed ${token.colorBorder}`,
    borderRadius: token.borderRadiusLG,
    background: token.colorFillAlter,
  },
  clickable: {
    cursor: "pointer",
    transition: "border-color 0.2s, background 0.2s",
    "&:hover": {
      borderColor: token.colorPrimary,
      background: `color-mix(in srgb, ${token.colorPrimaryBg} 50%, ${token.colorBgContainer})`,
    },
    "&:focus-visible": {
      outline: `2px solid ${token.colorPrimary}`,
      outlineOffset: 2,
    },
  },
  icon: {
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    color: token.colorIcon,
    fontSize: 24,
    lineHeight: 1,
  },
  iconError: {
    color: token.colorError,
  },
  action: {
    marginTop: token.marginXXS,
  },
}));

export interface EmptyStateProps {
  title: ReactNode;
  description?: ReactNode;
  icon?: ReactNode;
  /** Button or link below the text */
  action?: ReactNode;
  /** The same action as the section's add or edit button */
  onClick?: () => void;
  /** No border or background, for an empty state inside another surface */
  variant?: "card" | "plain";
  className?: string;
  testId?: string;
  /** `error` means a red icon and the alert role; prefer `ErrorState` */
  tone?: "default" | "error";
  /** Announce appearance as `role="status"` (search or filter result); no role by default */
  live?: boolean;
}

export function EmptyState({
  title,
  description,
  icon,
  action,
  onClick,
  variant = "card",
  tone = "default",
  live = false,
  className,
  testId,
}: EmptyStateProps) {
  const { styles, cx } = useStyles();
  return (
    <div
      role={onClick ? "button" : tone === "error" ? "alert" : live ? "status" : undefined}
      tabIndex={onClick ? 0 : undefined}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (event) => {
              if (
                event.target === event.currentTarget &&
                (event.key === "Enter" || event.key === " ")
              ) {
                event.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      data-testid={testId}
      className={cx(
        styles.root,
        variant === "card" && styles.card,
        onClick && styles.clickable,
        className,
      )}
    >
      {icon && (
        <div className={cx(styles.icon, tone === "error" && styles.iconError)} aria-hidden>
          {icon}
        </div>
      )}
      <Typography.Text strong>{title}</Typography.Text>
      {description && <Typography.Text type="secondary">{description}</Typography.Text>}
      {action && (
        <div
          className={styles.action}
          onClick={onClick ? (event) => event.stopPropagation() : undefined}
        >
          {action}
        </div>
      )}
    </div>
  );
}
