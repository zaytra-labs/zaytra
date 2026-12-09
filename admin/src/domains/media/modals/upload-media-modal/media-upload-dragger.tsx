"use client";

import { Upload, type UploadProps } from "antd";
import { createStyles } from "antd-style";
import type { ReactNode } from "react";

const useStyles = createStyles(({ token }) => ({
  dragger: {
    "&& .ant-upload-drag": {
      padding: 0,
      borderRadius: token.borderRadiusLG,
      border: `1px dashed ${token.colorBorder}`,
      background: token.colorFillAlter,
      transition: "all 0.2s ease",
      "&:hover": {
        borderColor: token.colorPrimary,
        background: `color-mix(in srgb, ${token.colorPrimaryBg} 50%, ${token.colorBgContainer})`,
      },
    },
    "& .ant-upload-drag .ant-upload-btn": {
      padding: "32px 24px !important",
    },
    "& .ant-upload-drag .ant-upload-drag-container": {
      display: "flex",
      flexDirection: "column",
      alignItems: "center",
      justifyContent: "center",
    },
  },
  icon: {
    fontSize: 48,
    color: token.colorPrimary,
  },
  title: {
    fontSize: 16,
    fontWeight: 600,
    color: token.colorText,
    margin: "0 0 4px",
    textAlign: "center" as const,
  },
  hint: {
    fontSize: 13,
    color: token.colorTextSecondary,
    textAlign: "center" as const,
    margin: "0 0 2px",
    lineHeight: 1.5,
  },
  browseLink: {
    color: token.colorPrimary,
    cursor: "pointer",
    fontWeight: 500,
    "&:hover": {
      textDecoration: "underline",
    },
  },
}));

interface MediaUploadDraggerProps extends UploadProps {
  icon: ReactNode;
  title: ReactNode;
  hint: ReactNode;
}

export function MediaUploadDragger({ icon, title, hint, ...uploadProps }: MediaUploadDraggerProps) {
  const { styles } = useStyles();

  return (
    <Upload.Dragger className={styles.dragger} {...uploadProps}>
      <span className={styles.icon}>{icon}</span>
      <p className={styles.title}>{title}</p>
      <p className={styles.hint}>{hint}</p>
    </Upload.Dragger>
  );
}

export function MediaUploadDraggerBrowseLink({ children }: { children: ReactNode }) {
  const { styles } = useStyles();

  return <span className={styles.browseLink}>{children}</span>;
}
