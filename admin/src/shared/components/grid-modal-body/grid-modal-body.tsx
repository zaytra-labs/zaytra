"use client";

import type { ReactNode } from "react";

import { cn } from "zaytra/admin";

export interface IGridModalBodyProps {
  /** Slot above the grid: filter bar, search, counters */
  toolbar?: ReactNode;
  /** Slot below the grid: totals, pagination, hints */
  footer?: ReactNode;
  /** The grid: it sets its own theme and scrolling */
  children: ReactNode;
  className?: string;
}

const styles = {
  root: "flex-1 min-h-0 flex flex-col overflow-hidden",
  toolbar: "shrink-0 border-b border-b-border bg-card",
  grid: "flex-1 min-h-0 w-full overflow-hidden",
  footer: "shrink-0 border-t border-t-border bg-card",
};

/**
 * Modal body with an AG Grid filling the whole area. Used inside `ModalFrame bleed`
 * (or `ModalLayout bleed`): the frame removes padding, the block stretches the grid vertically and
 * holds the toolbar and footer slots. The grid sets its own theme and AG Grid handles scrolling, so the outer container does not scroll.
 */
export const GridModalBody = ({ toolbar, footer, children, className }: IGridModalBodyProps) => {
  return (
    <div className={cn(styles.root, className)}>
      {toolbar ? <div className={styles.toolbar}>{toolbar}</div> : null}
      <div className={styles.grid}>{children}</div>
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </div>
  );
};
