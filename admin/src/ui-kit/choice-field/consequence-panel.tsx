"use client";

import type { ReactNode } from "react";
import { LuInfo } from "react-icons/lu";

import { cn, Text } from "zaytra/admin";

const styles = {
  root: "flex items-start gap-2 py-2 px-3 rounded-md bg-muted/60 border border-border",
  warning: "bg-warning/10 border-warning/40",
  icon: "flex-none mt-0.75 text-muted-foreground",
  text: "text-xs text-muted-foreground",
};

export interface ConsequencePanelProps {
  /** Empty content hides the panel, but the live region itself stays in the DOM and announces text changes */
  children?: ReactNode;
  /** `warning` for a choice with irreversible consequences */
  tone?: "default" | "warning";
  className?: string;
  testId?: string;
}

/** Explanation of the consequences of the selected option below `ChoiceField`. */
export function ConsequencePanel({
  children,
  tone = "default",
  className,
  testId,
}: ConsequencePanelProps) {
  const empty =
    children === undefined || children === null || children === false || children === "";
  return (
    <div role="status" aria-live="polite" aria-atomic="true" data-testid={testId}>
      {empty ? null : (
        <div className={cn(styles.root, tone === "warning" && styles.warning, className)}>
          <LuInfo className={styles.icon} aria-hidden />
          <Text className={styles.text}>{children}</Text>
        </div>
      )}
    </div>
  );
}
