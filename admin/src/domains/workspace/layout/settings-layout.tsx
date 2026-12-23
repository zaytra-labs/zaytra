"use client";

import { ReactNode } from "react";

import { cn } from "zaytra/admin";

// ============================================================================
// Styles
// ============================================================================

const styles = {
  // The same width and padding as `DataLayout`.
  layout: "flex w-full max-w-250 flex-col gap-6 px-4 pt-2 pb-6",
};

// ============================================================================
// Types
// ============================================================================

export interface ISettingsLayoutProps {
  children: ReactNode;
  className?: string;
  name?: string;
}

// ============================================================================
// Component
// ============================================================================

export const SettingsLayout = ({ children, className, name }: ISettingsLayoutProps) => {
  return (
    <div
      className={cn(styles.layout, className)}
      data-testid={name ? `${name}-layout` : "settings-layout"}
    >
      {children}
    </div>
  );
};
