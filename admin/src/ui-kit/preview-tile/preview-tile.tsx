"use client";

import type { ReactNode } from "react";

import { cn } from "zaytra/admin";

const styles = {
  tile: "flex items-center justify-between gap-3 min-h-15 py-2.5 px-3 bg-muted/60 rounded-md max-[681px]:items-start max-[681px]:flex-col max-[681px]:gap-2",
  tileError: "bg-destructive/10",
  copy: "flex flex-col gap-px min-w-0",
  label: "text-muted-foreground text-[11px] font-semibold leading-[17px]",
  value: "text-[15px] font-semibold leading-[21px] wrap-anywhere",
  valueChip:
    "self-start py-0.5 px-1.5 text-primary text-xs font-semibold leading-[18px] bg-primary/5 rounded-sm",
  empty: "text-muted-foreground/80 text-[13px] leading-[21px]",
  error: "text-destructive text-[13px] leading-[21px]",
  caption: "text-muted-foreground text-xs leading-[18px]",
};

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
      className={cn(styles.tile, status === "error" && styles.tileError, className)}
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
