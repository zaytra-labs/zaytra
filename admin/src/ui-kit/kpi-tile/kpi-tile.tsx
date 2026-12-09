"use client";

import type { ReactNode } from "react";
import { Typography, Tooltip, Flex, Skeleton } from "antd";
import { createStyles } from "antd-style";
import {
  LuCircleHelp as InfoCircleOutlined,
  LuArrowUp as ArrowUpOutlined,
  LuArrowDown as ArrowDownOutlined,
} from "react-icons/lu";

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

const useStyles = createStyles(({ token }) => ({
  tile: {
    padding: "8px 12px",
    background: token.colorBgContainer,
    borderRadius: 6,
    border: `1px solid ${token.colorBorderSecondary}`,
    cursor: "default",
    transition: "all 0.2s ease",
    position: "relative",
    minWidth: 0,
    flex: 1,
  },
  tileCompact: {
    padding: "6px 10px",
  },
  valueCompact: {
    fontSize: token.fontSizeLG,
  },
  tileClickable: {
    cursor: "pointer",
    "&:hover": {
      background: token.colorBgContainerDisabled,
      borderColor: token.colorBorder,
    },
  },
  tileWithLeading: {
    display: "grid",
    gridTemplateColumns: "auto minmax(0, 1fr)",
    gridTemplateRows: "auto 1fr auto",
    columnGap: token.marginSM,
  },
  leading: {
    position: "relative",
    gridColumn: 1,
    gridRow: "1 / span 3",
    minWidth: 0,
    minHeight: 0,
  },
  tileActive: {
    borderColor: token.colorPrimary,
    background: token.colorPrimaryBg,
  },
  tilePrimary: {
    flex: 1.5,
  },
  tileCentered: {
    textAlign: "center",
    display: "flex",
    flexDirection: "column",
    justifyContent: "center",
    minHeight: 56,
  },
  // Label
  label: {
    fontSize: 10,
    fontWeight: 500,
    color: token.colorTextTertiary,
    textTransform: "uppercase",
    letterSpacing: "0.3px",
  },
  infoIcon: {
    fontSize: 10,
    color: token.colorTextTertiary,
    cursor: "help",
  },
  badgeWrapper: {
    marginLeft: "auto",
  },
  // Icon
  icon: {
    fontSize: token.fontSizeLG,
    marginRight: token.marginXS,
    color: token.colorTextSecondary,
  },
  // Value
  value: {
    fontSize: token.fontSizeXL,
    fontWeight: 600,
    display: "block",
    minWidth: 0,
    maxWidth: "100%",
    overflow: "hidden",
    textOverflow: "ellipsis",
    whiteSpace: "nowrap",
    lineHeight: 1.2,
    color: token.colorText,
  },
  valueSkeleton: {
    display: "inline-flex",
    gap: 2,
  },
  valueSkeletonItem: {
    maxWidth: 14,
    maxHeight: 18,
    overflow: "hidden",
  },
  // Secondary
  secondary: {
    fontSize: 10,
    color: token.colorTextTertiary,
    display: "block",
    marginTop: 2,
  },
  // Trend indicator
  trendBadge: {
    display: "inline-flex",
    alignItems: "center",
    gap: 2,
    padding: "1px 6px",
    borderRadius: 10,
    fontSize: 10,
    fontWeight: 500,
    whiteSpace: "nowrap",
  },
  trendPositive: {
    background: token.colorSuccessBg,
    color: token.colorSuccess,
  },
  trendNegative: {
    background: token.colorErrorBg,
    color: token.colorError,
  },
  trendNeutral: {
    background: token.colorBgContainerDisabled,
    color: token.colorTextSecondary,
  },
  trendArrow: {
    fontSize: 8,
  },
  trendSuffix: {
    fontSize: 8,
    fontWeight: 400,
    opacity: 0.6,
  },
}));

// ============================================================================
// Sub-components
// ============================================================================

interface ITrendIndicatorProps {
  value: number;
  suffix?: string;
}

const TrendIndicator = ({ value, suffix = "%" }: ITrendIndicatorProps) => {
  const { styles, cx } = useStyles();
  const isPositive = value > 0;
  const isNeutral = value === 0;

  return (
    <span
      className={cx(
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
  const { styles, cx } = useStyles();

  return (
    <div
      className={cx(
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
      <Flex
        align="center"
        gap={4}
        justify={centered ? "center" : undefined}
        style={{ marginBottom: 2 }}
      >
        <Typography.Text className={styles.label}>{label}</Typography.Text>
        {tooltip && (
          <Tooltip title={tooltip}>
            <InfoCircleOutlined className={styles.infoIcon} />
          </Tooltip>
        )}
        {badge && <div className={styles.badgeWrapper}>{badge}</div>}
      </Flex>

      {content ? (
        <div className={contentClassName}>{content}</div>
      ) : (
        /* Value with optional icon */
        <Flex align="center" justify={centered ? "center" : undefined}>
          {icon && <span className={styles.icon}>{icon}</span>}
          {loading ? (
            <div className={styles.valueSkeleton}>
              <div className={styles.valueSkeletonItem}>
                <Skeleton.Button block active size="small" />
              </div>
              <div className={styles.valueSkeletonItem}>
                <Skeleton.Button block active size="small" />
              </div>
              <div className={styles.valueSkeletonItem}>
                <Skeleton.Button block active size="small" />
              </div>
              <div className={styles.valueSkeletonItem}>
                <Skeleton.Button block active size="small" />
              </div>
            </div>
          ) : (
            <Typography.Text
              className={cx(
                styles.value,
                size === "compact" && styles.valueCompact,
                valueClassName,
              )}
            >
              {value}
            </Typography.Text>
          )}
        </Flex>
      )}

      {/* Secondary row: secondary text + trend */}
      {(secondary || trend !== undefined) && (
        <Flex
          align="center"
          gap={8}
          justify={centered ? "center" : undefined}
          style={{ marginTop: 4 }}
        >
          {secondary && <Typography.Text className={styles.secondary}>{secondary}</Typography.Text>}
          {trend !== undefined && <TrendIndicator value={trend} suffix={trendSuffix} />}
        </Flex>
      )}
    </div>
  );
};

// Re-export types
export type { ITrendIndicatorProps };
