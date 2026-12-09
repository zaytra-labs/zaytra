"use client";

import type { ReactNode } from "react";
import { Typography } from "antd";
import { LuInfo as InfoOutlined } from "react-icons/lu";
import { createStyles } from "antd-style";

const useStyles = createStyles(({ token }) => ({
  root: {
    display: "flex",
    alignItems: "center",
    gap: 8,
    padding: "12px 14px",
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: 10,
    background: token.colorFillQuaternary,
  },
  icon: {
    width: 28,
    height: 28,
    flex: "0 0 28px",
    display: "flex",
    alignItems: "center",
    justifyContent: "center",
    borderRadius: 8,
    background: token.colorBgContainer,
    color: token.colorTextSecondary,
    fontSize: 15,
  },
  text: {
    fontSize: 12,
    color: token.colorTextSecondary,
  },
}));

export interface InfoNoteProps {
  children: ReactNode;
  className?: string;
}

export function InfoNote({ children, className }: InfoNoteProps) {
  const { styles, cx } = useStyles();

  return (
    <div className={cx(styles.root, className)}>
      <span className={styles.icon} aria-hidden>
        <InfoOutlined />
      </span>
      <Typography.Text className={styles.text}>{children}</Typography.Text>
    </div>
  );
}
