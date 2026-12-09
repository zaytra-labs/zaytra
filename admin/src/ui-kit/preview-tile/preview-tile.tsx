"use client";

import type { ReactNode } from "react";
import { createStyles } from "antd-style";

const useStyles = createStyles(({ token }) => ({
  tile: {
    display: "flex",
    alignItems: "center",
    justifyContent: "space-between",
    gap: token.marginSM,
    minHeight: 60,
    padding: "10px 12px",
    background: token.colorFillQuaternary,
    borderRadius: token.borderRadius,
    "@media (max-width: 680px)": {
      alignItems: "flex-start",
      flexDirection: "column",
      gap: token.marginXS,
    },
  },
  tileError: {
    background: token.colorErrorBg,
  },
  copy: {
    display: "flex",
    flexDirection: "column",
    gap: 1,
    minWidth: 0,
  },
  label: {
    color: token.colorTextSecondary,
    fontSize: 11,
    fontWeight: 600,
    lineHeight: "17px",
  },
  value: {
    fontSize: 15,
    fontWeight: 600,
    lineHeight: "21px",
    overflowWrap: "anywhere",
  },
  valueChip: {
    alignSelf: "flex-start",
    padding: "2px 6px",
    color: token.colorPrimary,
    fontSize: 12,
    fontWeight: 600,
    lineHeight: "18px",
    background: token.colorPrimaryBg,
    borderRadius: token.borderRadiusSM,
  },
  empty: {
    color: token.colorTextTertiary,
    fontSize: 13,
    lineHeight: "21px",
  },
  error: {
    color: token.colorError,
    fontSize: 13,
    lineHeight: "21px",
  },
  caption: {
    color: token.colorTextSecondary,
    fontSize: 12,
    lineHeight: "18px",
  },
}));

export type PreviewTileStatus = "ready" | "empty" | "error";
export type PreviewTileValueVariant = "text" | "chip";

export interface IPreviewTileProps {
  /** Tile title, for example "How it will look" */
  label: ReactNode;
  /** The result the user will see; shown large */
  value?: ReactNode;
  /** Label on the right: allowed values, an explanation */
  caption?: ReactNode;
  /** `empty` and `error` replace the value with the `emptyText` and `error` text */
  status?: PreviewTileStatus;
  /** Text when there is no value for the preview yet */
  emptyText?: ReactNode;
  /** Error text when the preview cannot be built */
  error?: ReactNode;
  /** `text` is large text, `chip` is a compact label (numbers, codes) */
  valueVariant?: PreviewTileValueVariant;
  className?: string;
  testId?: string;
}

/**
 * A live preview tile inside a modal form: shows the result of a setting, "how it will
 * look", and updates together with the form values. Supports an empty state and an error.
 */
export const PreviewTile = ({
  label,
  value,
  caption,
  status = "ready",
  emptyText,
  error,
  valueVariant = "text",
  className,
  testId,
}: IPreviewTileProps) => {
  const { styles, cx } = useStyles();

  const body =
    status === "error" ? (
      <span className={styles.error} role="alert">
        {error}
      </span>
    ) : status === "empty" ? (
      <span className={styles.empty}>{emptyText}</span>
    ) : (
      <span className={valueVariant === "chip" ? styles.valueChip : styles.value}>{value}</span>
    );

  return (
    <div
      className={cx(styles.tile, status === "error" && styles.tileError, className)}
      data-testid={testId}
    >
      <div className={styles.copy}>
        <span className={styles.label}>{label}</span>
        {body}
      </div>
      {caption && status === "ready" ? <span className={styles.caption}>{caption}</span> : null}
    </div>
  );
};
