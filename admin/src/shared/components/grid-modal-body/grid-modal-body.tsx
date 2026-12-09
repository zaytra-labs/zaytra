"use client";

import { createStyles } from "antd-style";
import type { ReactNode } from "react";

export interface IGridModalBodyProps {
  /** Slot above the grid: filter bar, search, counters */
  toolbar?: ReactNode;
  /** Slot below the grid: totals, pagination, hints */
  footer?: ReactNode;
  /** The grid: it sets its own theme and scrolling */
  children: ReactNode;
  className?: string;
}

const useStyles = createStyles(({ token }) => ({
  root: {
    flex: 1,
    minHeight: 0,
    display: "flex",
    flexDirection: "column",
    overflow: "hidden",
  },
  toolbar: {
    flexShrink: 0,
    borderBottom: `1px solid ${token.colorBorderSecondary}`,
    background: token.colorBgContainer,
  },
  grid: {
    flex: 1,
    minHeight: 0,
    width: "100%",
    overflow: "hidden",
  },
  footer: {
    flexShrink: 0,
    borderTop: `1px solid ${token.colorBorderSecondary}`,
    background: token.colorBgContainer,
  },
}));

/**
 * Modal body with an AG Grid filling the whole area. Used inside `ModalFrame bleed`
 * (or `ModalLayout bleed`): the frame removes padding, the block stretches the grid vertically and
 * holds the toolbar and footer slots. The grid sets its own theme and AG Grid handles scrolling, so the outer container does not scroll.
 */
export const GridModalBody = ({ toolbar, footer, children, className }: IGridModalBodyProps) => {
  const { styles, cx } = useStyles();
  return (
    <div className={cx(styles.root, className)}>
      {toolbar ? <div className={styles.toolbar}>{toolbar}</div> : null}
      <div className={styles.grid}>{children}</div>
      {footer ? <div className={styles.footer}>{footer}</div> : null}
    </div>
  );
};
