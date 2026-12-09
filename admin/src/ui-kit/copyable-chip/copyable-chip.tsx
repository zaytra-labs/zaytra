"use client";

import { useId, useState, type ReactNode } from "react";
import { Tag, Typography } from "antd";
import { LuCheck, LuCopy } from "react-icons/lu";
import { createStyles } from "antd-style";

// ============================================================================
// Types
// ============================================================================

export interface ICopyableChipProps {
  /** Accessible label for the chip */
  label?: ReactNode;
  /** Value to copy to clipboard */
  value: string;
  /** Display value (if different from copy value) */
  displayValue?: string;
  /** Use monospace font */
  mono?: boolean;
  /** Test id forwarded to the rendered chip */
  "data-testid"?: string;
}

// ============================================================================
// Styles
// ============================================================================

const useStyles = createStyles(({ token }) => ({
  chip: {
    cursor: "pointer",
    margin: 0,
  },
  value: {
    fontSize: 11,
    lineHeight: "16px",
    color: token.colorTextSecondary,
  },
  valueMono: {
    fontSize: 11,
    lineHeight: "16px",
    color: token.colorTextSecondary,
    fontFamily: "ui-monospace, SFMono-Regular, monospace",
  },
  accessibleLabel: {
    position: "absolute",
    width: 1,
    height: 1,
    padding: 0,
    margin: -1,
    overflow: "hidden",
    clip: "rect(0, 0, 0, 0)",
    whiteSpace: "nowrap",
    border: 0,
  },
}));

// ============================================================================
// Component
// ============================================================================

export const CopyableChip = ({
  label,
  value,
  displayValue,
  mono,
  "data-testid": dataTestId,
}: ICopyableChipProps) => {
  const { styles } = useStyles();
  const labelId = useId();
  const [copied, setCopied] = useState(false);
  const stringLabel = typeof label === "string" ? label : undefined;
  const richLabel = label && !stringLabel ? label : undefined;

  const handleCopy = () => {
    navigator.clipboard.writeText(value);
    setCopied(true);
    setTimeout(() => setCopied(false), 1500);
  };

  return (
    <Tag
      variant="outlined"
      color="default"
      onClick={handleCopy}
      className={styles.chip}
      data-testid={dataTestId}
      aria-label={stringLabel}
      aria-labelledby={richLabel ? labelId : undefined}
      icon={copied ? <LuCheck /> : <LuCopy />}
    >
      {richLabel ? (
        <span id={labelId} className={styles.accessibleLabel}>
          {richLabel}
        </span>
      ) : null}
      <Typography.Text className={mono ? styles.valueMono : styles.value}>
        {displayValue || value}
      </Typography.Text>
    </Tag>
  );
};
