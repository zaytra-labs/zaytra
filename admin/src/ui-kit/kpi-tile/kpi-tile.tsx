"use client";

import type { ReactNode } from "react";
import {
  LuInfo as InfoCircleOutlined,
  LuArrowUp as ArrowUpOutlined,
  LuArrowDown as ArrowDownOutlined,
} from "react-icons/lu";

import { cn, Text, Tooltip, TooltipTrigger, TooltipContent, Skeleton } from "zaytra/admin";

// ============================================================================
// Types
// ============================================================================

/** `compact` is for modals and dense sections: smaller padding and value size */
export type KPITileSize = "default" | "compact";

export interface IKPITileProps {
  /** Tile size; defaults to `default` */
  size?: KPITileSize;
  /** Label text displayed above value */
  label: ReactNode;
  /** Main value to display */
  value?: ReactNode;
  /** Display a skeleton instead of the main value */
  loading?: boolean;
  /** Visual displayed to the left of the label and value, spanning the tile height */
  leading?: ReactNode;
  /** Custom content displayed instead of the standard value row */
  content?: ReactNode;
  /** Custom className for custom content */
  contentClassName?: string;
  /** Secondary text below value */
  secondary?: ReactNode;
  /** Tooltip text for info icon */
  tooltip?: ReactNode;
  /** Badge element (tag, icon, etc.) */
  badge?: ReactNode;
  /** Icon to display before value */
  icon?: ReactNode;
  /** Active/selected state */
  active?: boolean;
  /** Click handler */
  onClick?: () => void;
  /** Primary tile style (larger) */
  isPrimary?: boolean;
  /** Trend value for indicator */
  trend?: number;
  /** Trend suffix (default: '%') */
  trendSuffix?: string;
  /** Center content */
  centered?: boolean;
  /** Custom className */
  className?: string;
  /** Custom className for the main value */
  valueClassName?: string;
  /** Test id for integration tests */
  dataTestId?: string;
}

// ============================================================================
// Styles
// ============================================================================

const styles = {
  tile: "relative min-w-0 flex-1 cursor-default rounded-xl border border-border bg-card p-4 transition-colors duration-200",
  tileCompact: "rounded-lg px-3 py-2",
  valueCompact: "text-base",
  tileClickable: "cursor-pointer hover:bg-muted hover:border-input",
  tileWithLeading: "grid grid-cols-[auto_minmax(0,_1fr)] grid-rows-[auto_1fr_auto] gap-x-3",
  leading: "relative col-[1] row-[1_/_span_3] min-w-0 min-h-0",
  tileActive: "border-primary bg-primary/5",
  tilePrimary: "flex-[1.5]",
  tileCentered: "text-center flex flex-col justify-center min-h-14",
  label: "text-sm text-muted-foreground",
  infoIcon: "size-3.5 text-muted-foreground cursor-help",
  badgeWrapper: "ml-auto",
  icon: "text-base mr-2 text-muted-foreground",
  value:
    "text-2xl leading-8 font-semibold block min-w-0 max-w-full overflow-hidden text-ellipsis whitespace-nowrap text-foreground",
  valueSkeleton: "inline-flex gap-0.5",
  valueSkeletonItem: "max-w-3.5 max-h-4.5 overflow-hidden",
  secondary: "block text-xs text-muted-foreground",
  trendBadge:
    "inline-flex items-center gap-0.5 py-px px-1.5 rounded-full text-xs font-medium whitespace-nowrap",
  trendPositive: "bg-success/10 text-success",
  trendNegative: "bg-destructive/10 text-destructive-emphasis",
  trendNeutral: "bg-muted text-muted-foreground",
  trendArrow: "text-xs",
  trendSuffix: "text-xs font-normal",
};

// ============================================================================
// Sub-components
// ============================================================================

interface ITrendIndicatorProps {
  value: number;
  suffix?: string;
}

const TrendIndicator = ({ value, suffix = "%" }: ITrendIndicatorProps) => {
  const isPositive = value > 0;
  const isNeutral = value === 0;

  return (
    <span
      className={cn(
        styles.trendBadge,
        isNeutral ? styles.trendNeutral : isPositive ? styles.trendPositive : styles.trendNegative,
      )}
    >
      {!isNeutral && (
        <span className={styles.trendArrow}>
          {isPositive ? <ArrowUpOutlined /> : <ArrowDownOutlined />}
        </span>
      )}
      <span>
        {isPositive ? "+" : ""}
        {value}
      </span>
      {suffix && <span className={styles.trendSuffix}>{suffix}</span>}
    </span>
  );
};

// ============================================================================
// Main Component
// ============================================================================

export const KPITile = ({
  size = "default",
  label,
  value,
  loading,
  leading,
  content,
  contentClassName,
  secondary,
  tooltip,
  badge,
  icon,
  active,
  onClick,
  isPrimary,
  trend,
  trendSuffix = "%",
  centered,
  className,
  valueClassName,
  dataTestId,
}: IKPITileProps) => {
  return (
    <div
      className={cn(
        styles.tile,
        size === "compact" && styles.tileCompact,
        !!onClick && styles.tileClickable,
        !!active && styles.tileActive,
        !!centered && styles.tileCentered,
        !!leading && styles.tileWithLeading,
        !!isPrimary && styles.tilePrimary,
        className,
      )}
      onClick={onClick}
      data-testid={dataTestId}
    >
      {leading && <div className={styles.leading}>{leading}</div>}
      {/* Header row: label + info icon + badge */}
      <div className={cn("mb-1 flex items-center gap-2", !!centered && "justify-center")}>
        <Text className={styles.label}>{label}</Text>
        {tooltip && (
          <Tooltip>
            <TooltipTrigger asChild>
              <InfoCircleOutlined className={styles.infoIcon} />
            </TooltipTrigger>
            <TooltipContent>{tooltip}</TooltipContent>
          </Tooltip>
        )}
        {badge && <div className={styles.badgeWrapper}>{badge}</div>}
      </div>

      {content ? (
        <div className={contentClassName}>{content}</div>
      ) : (
        /* Value with optional icon */
        <div
          className="flex items-center"
          style={{ justifyContent: centered ? "center" : undefined }}
        >
          {icon && <span className={styles.icon}>{icon}</span>}
          {loading ? (
            <div className={styles.valueSkeleton}>
              <div className={styles.valueSkeletonItem}>
                <Skeleton className="h-6 w-full" />
              </div>
              <div className={styles.valueSkeletonItem}>
                <Skeleton className="h-6 w-full" />
              </div>
              <div className={styles.valueSkeletonItem}>
                <Skeleton className="h-6 w-full" />
              </div>
              <div className={styles.valueSkeletonItem}>
                <Skeleton className="h-6 w-full" />
              </div>
            </div>
          ) : (
            <Text
              className={cn(
                styles.value,
                size === "compact" && styles.valueCompact,
                valueClassName,
              )}
            >
              {value}
            </Text>
          )}
        </div>
      )}

      {/* Secondary row: secondary text + trend */}
      {(secondary || trend !== undefined) && (
        <div
          className="flex gap-2 items-center"
          style={{ justifyContent: centered ? "center" : undefined, marginTop: 4 }}
        >
          {secondary && <Text className={styles.secondary}>{secondary}</Text>}
          {trend !== undefined && <TrendIndicator value={trend} suffix={trendSuffix} />}
        </div>
      )}
    </div>
  );
};

// Re-export types
export type { ITrendIndicatorProps };
