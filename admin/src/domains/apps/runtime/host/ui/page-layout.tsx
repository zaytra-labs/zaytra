"use client";

import { Typography } from "antd";
import { createStyles } from "antd-style";
import { DataLayout } from "@/layouts/data";
import type { AdminPageLayoutProps } from "zaytra/admin";

const useStyles = createStyles(({ token }) => ({
  content: {
    display: "flex",
    flexDirection: "column",
    gap: token.padding,
    paddingBottom: token.padding,
  },
  description: {
    display: "block",
  },
  title: {
    alignItems: "center",
    display: "inline-flex",
    gap: token.paddingSM,
  },
}));

export function ExtensionPageLayout({
  title,
  description,
  icon,
  actions,
  onBack,
  onCreate,
  children,
}: AdminPageLayoutProps) {
  const { styles } = useStyles();

  return (
    <DataLayout
      extra={actions}
      name="admin-app"
      onBack={onBack}
      onCreate={onCreate}
      title={
        <span className={styles.title}>
          {icon}
          {title}
        </span>
      }
    >
      <div className={styles.content}>
        {description ? (
          <Typography.Text className={styles.description} type="secondary">
            {description}
          </Typography.Text>
        ) : null}
        {children}
      </div>
    </DataLayout>
  );
}
