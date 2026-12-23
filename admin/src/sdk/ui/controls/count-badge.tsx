import type { ReactNode } from "react";

import { cn } from "../shadcn/utils";

export interface CountBadgeProps {
  count?: number;
  /** Shows `0` instead of hiding the badge */
  showZero?: boolean;
  /** Larger counts render as `{overflowCount}+` */
  overflowCount?: number;
  /** `primary` (default) or `foreground` pill */
  tone?: "primary" | "foreground" | "destructive";
  /** With children the badge sits on their top-right corner */
  children?: ReactNode;
  /** Shift of the corner badge: right and down, in px */
  offset?: [number, number];
  className?: string;
  "data-testid"?: string;
  "data-count"?: number;
}

const toneClasses = {
  primary: "bg-primary text-primary-foreground",
  foreground: "bg-foreground text-background",
  destructive: "bg-destructive text-white",
};

/** Numeric badge: a counter pill on its own or on the corner of its children. */
export function CountBadge({
  count = 0,
  showZero = false,
  overflowCount = 99,
  tone = "primary",
  children,
  offset = [0, 0],
  className,
  "data-testid": testId,
  "data-count": dataCount,
}: CountBadgeProps) {
  const visible = count > 0 || showZero;
  const pill = visible ? (
    <span
      className={cn(
        "inline-flex h-5 min-w-5 items-center justify-center rounded-full px-1.5 text-xs leading-none font-normal tabular-nums whitespace-nowrap shadow-[0_0_0_1px_var(--background)]",
        toneClasses[tone],
        children !== undefined && "absolute top-0 right-0 translate-x-1/2 -translate-y-1/2",
        className,
      )}
      style={children !== undefined ? { marginRight: -offset[0], marginTop: offset[1] } : undefined}
    >
      {count > overflowCount ? `${overflowCount}+` : count}
    </span>
  ) : null;

  if (children === undefined) {
    return pill ? (
      <span data-testid={testId} data-count={dataCount}>
        {pill}
      </span>
    ) : null;
  }
  return (
    <span className="relative inline-flex" data-testid={testId} data-count={dataCount}>
      {children}
      {pill}
    </span>
  );
}
