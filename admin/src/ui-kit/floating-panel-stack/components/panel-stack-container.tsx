"use client";

import { useState, useEffect, type ReactNode } from "react";
import { createPortal } from "react-dom";
import "../floating-panel.css";

import { cn } from "zaytra/admin";

// ============================================================================
// Styles
// ============================================================================

const styles = {
  container: "fixed bottom-6 left-1/2 [transform:translateX(-50%)] z-[1000] pointer-events-none",
};

// ============================================================================
// Component
// ============================================================================

export interface PanelStackContainerProps {
  children: ReactNode;
  className?: string;
  /** Animation duration in ms */
  animationDuration?: number;
}

export function PanelStackContainer({ children, className }: PanelStackContainerProps) {
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);
  }, []);

  if (!mounted) {
    return null;
  }

  const content = (
    <>
      <div className={cn(styles.container, className)}>{children}</div>
    </>
  );

  return createPortal(content, document.body);
}
