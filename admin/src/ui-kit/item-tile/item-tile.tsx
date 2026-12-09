"use client";

import type { KeyboardEvent, ReactNode } from "react";
import { createStyles } from "antd-style";
import { LuChevronRight } from "react-icons/lu";

const useStyles = createStyles(({ token }) => ({
  root: {
    boxSizing: "border-box",
    display: "flex",
    alignItems: "center",
    gap: 8,
    width: "100%",
    minHeight: 64,
    minWidth: 0,
    padding: 12,
    overflow: "hidden",
    color: token.colorText,
    background: token.colorBgContainer,
    border: `1px solid ${token.colorBorderSecondary}`,
    borderRadius: 8,
  },
  row: {
    gap: 16,
    padding: "10px 16px",
    border: 0,
    borderRadius: 0,
  },
  interactive: {
    cursor: "pointer",
    transition: `background-color ${token.motionDurationMid}, border-color ${token.motionDurationMid}`,
    "&:hover": { background: token.colorFillQuaternary, borderColor: token.colorBorder },
    "&:focus-visible": { outline: `2px solid ${token.colorPrimaryBorder}`, outlineOffset: 2 },
  },
  rowInteractive: {
    "&:focus-visible": { outlineOffset: -2 },
  },
  selected: { background: token.colorFillQuaternary },
  leading: {
    display: "grid",
    flex: "0 0 auto",
    placeItems: "center",
    minWidth: 20,
    minHeight: 20,
    fontSize: 20,
    "& > svg": { width: 20, height: 20 },
  },
  content: {
    display: "flex",
    flex: 1,
    flexDirection: "column",
    gap: 2,
    minWidth: 0,
    overflow: "hidden",
    whiteSpace: "nowrap",
  },
  title: {
    overflow: "hidden",
    fontSize: 13,
    fontWeight: 500,
    lineHeight: "19px",
    textOverflow: "ellipsis",
  },
  description: {
    overflow: "hidden",
    color: token.colorTextSecondary,
    fontSize: 14,
    lineHeight: "18px",
    textOverflow: "ellipsis",
  },
  trailing: { display: "flex", flex: "0 0 auto", alignItems: "center" },
  control: { display: "flex", flex: "0 0 auto", alignItems: "center", cursor: "default" },
  chevron: { flex: "0 0 auto", width: 14, height: 14, color: token.colorText },
  divider: {
    width: "100%",
    height: 1,
    background: token.colorBorderSecondary,
  },
}));

/**
 * `tile` is a standalone tile with a border (grids, cards);
 * `row` is a list row in `Section flush`: no border, rows are separated by `ItemTileDivider`.
 */
export type ItemTileVariant = "tile" | "row";

export interface ItemTileProps {
  title: ReactNode;
  description?: ReactNode;
  leading?: ReactNode;
  /** Passive content on the right: status, tag, counter. Clicking it opens the item. */
  trailing?: ReactNode;
  /** A custom control on the right (switch, button): clicking it does not open the item. */
  control?: ReactNode;
  onClick?: () => void;
  selected?: boolean;
  variant?: ItemTileVariant;
  /** Navigation chevron on the right; present by default on a clickable `row`. */
  chevron?: boolean;
  ariaLabel?: string;
  className?: string;
  dataTestId?: string;
}

export const ItemTile = ({
  title,
  description,
  leading,
  trailing,
  control,
  onClick,
  selected = false,
  variant = "tile",
  chevron,
  ariaLabel,
  className,
  dataTestId,
}: ItemTileProps) => {
  const { styles, cx } = useStyles();
  const isRow = variant === "row";
  const showChevron = chevron ?? (isRow && !!onClick);

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (!onClick || event.target !== event.currentTarget) {
      return;
    }
    if (event.key !== "Enter" && event.key !== " ") {
      return;
    }
    event.preventDefault();
    onClick();
  };

  return (
    <div
      aria-label={ariaLabel}
      aria-pressed={onClick && !isRow ? selected : undefined}
      className={cx(
        styles.root,
        isRow && styles.row,
        onClick && styles.interactive,
        onClick && isRow && styles.rowInteractive,
        selected && styles.selected,
        className,
      )}
      data-testid={dataTestId}
      onClick={onClick}
      onKeyDown={handleKeyDown}
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      {leading !== undefined && leading !== null ? (
        <span className={styles.leading}>{leading}</span>
      ) : null}
      <span className={styles.content}>
        <span className={styles.title}>{title}</span>
        {description !== undefined && description !== null ? (
          <span className={styles.description}>{description}</span>
        ) : null}
      </span>
      {control !== undefined && control !== null ? (
        <span
          className={styles.control}
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          {control}
        </span>
      ) : null}
      {trailing !== undefined && trailing !== null ? (
        <span className={styles.trailing}>{trailing}</span>
      ) : null}
      {showChevron ? <LuChevronRight aria-hidden className={styles.chevron} /> : null}
    </div>
  );
};

/** Divider between `ItemTile variant="row"` rows inside `Section flush`. */
export function ItemTileDivider({ className }: { className?: string }) {
  const { styles, cx } = useStyles();
  return <div aria-hidden className={cx(styles.divider, className)} />;
}
