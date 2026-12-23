"use client";

import { useId, useState, type ReactNode } from "react";
import { LuCheck, LuCopy } from "react-icons/lu";
import { Badge, Text } from "zaytra/admin";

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

const styles = {
  chip: "m-0 h-6 cursor-pointer rounded-sm",
  value: "text-xs text-muted-foreground",
  valueMono: "font-mono text-xs text-muted-foreground",
  accessibleLabel:
    "absolute w-px h-px p-0 -m-px overflow-hidden [clip:rect(0,_0,_0,_0)] whitespace-nowrap border-0",
};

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
    <Badge
      variant="secondary"
      onClick={handleCopy}
      className={styles.chip}
      data-testid={dataTestId}
      aria-label={stringLabel}
      aria-labelledby={richLabel ? labelId : undefined}
    >
      {copied ? <LuCheck /> : <LuCopy />}
      {richLabel ? (
        <span id={labelId} className={styles.accessibleLabel}>
          {richLabel}
        </span>
      ) : null}
      <Text className={mono ? styles.valueMono : styles.value}>{displayValue || value}</Text>
    </Badge>
  );
};
