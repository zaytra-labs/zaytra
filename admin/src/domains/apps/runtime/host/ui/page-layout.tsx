"use client";

import { DataLayout } from "@/layouts/data";
import type { AdminPageLayoutProps } from "zaytra/admin";

const styles = {
  content: "flex flex-col gap-6",
  title: "items-center inline-flex gap-3",
};

export function ExtensionPageLayout({
  title,
  description,
  icon,
  actions,
  onBack,
  onCreate,
  fullWidth,
  children,
}: AdminPageLayoutProps) {
  return (
    <DataLayout
      extra={actions}
      name="admin-app"
      onBack={onBack}
      onCreate={onCreate}
      fullWidth={fullWidth}
      description={description}
      title={
        <span className={styles.title}>
          {icon}
          {title}
        </span>
      }
    >
      <div className={styles.content}>{children}</div>
    </DataLayout>
  );
}
