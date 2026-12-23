"use client";

import type { ReactNode } from "react";

import { cn } from "zaytra/admin";

// ============================================================================
// Styles
// ============================================================================

const styles = {
  panel:
    "box-border flex h-13 max-w-[calc(100vw-32px)] items-center gap-3 rounded-xl border border-border bg-popover px-2 text-popover-foreground shadow-lg",
};

// ============================================================================
// Component
// ============================================================================

export interface PanelBaseProps {
  children: ReactNode;
  className?: string;
  width?: number | string;
  style?: React.CSSProperties;
}

export function PanelBase({ children, className, width = "max-content", style }: PanelBaseProps) {
  return (
    <div className={cn(styles.panel, className)} style={{ width, ...style }}>
      {children}
    </div>
  );
}
