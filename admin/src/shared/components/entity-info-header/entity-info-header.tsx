"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";

import {
  LuArchive,
  LuBan,
  LuBox,
  LuCheck,
  LuCircleCheck,
  LuCirclePlay,
  LuCopy,
  LuEllipsis,
  LuEye,
  LuLandmark,
  LuLink,
  LuListOrdered,
  LuLock,
  LuMerge,
  LuPause,
  LuPencil,
  LuShare2,
  LuSparkles,
  LuTrash2,
  LuUser,
} from "react-icons/lu";
import { EntityAuditMetadata } from "@/domains/audit";
import { CopyableChip } from "@/ui-kit/copyable-chip";
import { KPITile } from "@/ui-kit/kpi-tile";
import {
  Badge,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Text,
  Button,
  Title,
  Paragraph,
  cn,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Switch,
  SegmentedControl,
  ActionMenu,
  type ActionMenuItem,
  type BadgeVariant,
} from "zaytra/admin";
import { FormattedMessage, useIntl } from "react-intl";
import { formatAdminMessage } from "@/localization";
import { useCopyAdminUrl } from "@/layouts/modals";

export type EntityInfoHeaderIcon =
  | "archive"
  | "ban"
  | "box"
  | "check"
  | "circle-check"
  | "copy"
  | "edit"
  | "enable"
  | "eye"
  | "landmark"
  | "link"
  | "list"
  | "lock"
  | "merge"
  | "pause"
  | "share"
  | "sparkles"
  | "trash"
  | "user";

/** Header icon: a name from the set below or a ready element (`<LuStar />`) */
export type IEntityInfoHeaderIconProp = EntityInfoHeaderIcon | ReactNode;

export interface IEntityInfoHeaderStatus {
  key: string;
  label: ReactNode;
  variant?: BadgeVariant;
  icon?: IEntityInfoHeaderIconProp;
  tooltip?: ReactNode;
  testId?: string;
}

export interface IEntityInfoHeaderAudit {
  entityId: string;
  occurredAt?: Date | string | null;
  verb?: string;
}

export interface IEntityInfoHeaderIdentifier {
  key: "id" | "handle" | "code" | "owner";
  label?: string;
  value: string;
  displayValue?: string;
  mono?: boolean;
  testId?: string;
}

/**
 * Header KPI contract: real data only. A metric without a value (`null` / `undefined`) and without
 * `loading` is not rendered; placeholders and "mock" numbers are not passed to the header.
 */
export interface IEntityInfoHeaderMetric {
  key: string;
  label: string;
  value?: string | number | null;
  loading?: boolean;
  trend?: number;
  trendSuffix?: string;
  tooltip?: string;
  testId?: string;
}

export interface IEntityInfoHeaderAction {
  key: string;
  label: string;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  icon?: IEntityInfoHeaderIconProp;
  onSelect: () => void;
  testId?: string;
}

interface IEntityInfoHeaderQuickActionBase {
  key: string;
  label: string;
  icon: IEntityInfoHeaderIconProp;
  disabled?: boolean;
  testId?: string;
}

export type IEntityInfoHeaderQuickAction = IEntityInfoHeaderQuickActionBase &
  ({ kind: "copy-admin-url"; onSelect?: never } | { kind?: never; onSelect: () => void });

export interface IEntityInfoHeaderPeriod {
  label: string;
  value: string;
}

export interface IEntityInfoHeaderMetricsControl {
  periods: IEntityInfoHeaderPeriod[];
  value: string;
  onChange: (value: string) => void;
  compareEnabled?: boolean;
  onCompareChange?: (enabled: boolean) => void;
}

export interface IEntityInfoHeaderAvatar {
  src?: string | null;
  fallback?: string;
  icon?: IEntityInfoHeaderIconProp;
  /** `circle` (default) for people, `square` for organizations and other entities */
  shape?: "circle" | "square";
  onClick?: () => void;
  testId?: string;
}

export interface IEntityInfoHeaderProps {
  "data-testid"?: string;
  title: string;
  /** Content before the title on the same line (for example, a review rating) */
  titlePrefix?: ReactNode;
  titleTestId?: string;
  subtitle?: string;
  statuses?: IEntityInfoHeaderStatus[];
  /** Ready badges next to the title, for a domain with its own badge component */
  badges?: ReactNode;
  audit?: IEntityInfoHeaderAudit;
  metadata?: string[];
  avatar?: IEntityInfoHeaderAvatar;
  markerColor?: string | null;
  identifiers?: IEntityInfoHeaderIdentifier[];
  description?: string | null;
  metrics?: IEntityInfoHeaderMetric[];
  metricsControl?: IEntityInfoHeaderMetricsControl;
  actionsExtra?: ReactNode;
  quickActions?: IEntityInfoHeaderQuickAction[];
  /** The first action is a button; the rest are in the menu next to it */
  actions?: IEntityInfoHeaderAction[];
  actionsTestId?: string;
}

const icons = {
  archive: LuArchive,
  ban: LuBan,
  box: LuBox,
  check: LuCheck,
  "circle-check": LuCircleCheck,
  copy: LuCopy,
  edit: LuPencil,
  enable: LuCirclePlay,
  eye: LuEye,
  landmark: LuLandmark,
  link: LuLink,
  list: LuListOrdered,
  lock: LuLock,
  merge: LuMerge,
  pause: LuPause,
  share: LuShare2,
  sparkles: LuSparkles,
  trash: LuTrash2,
  user: LuUser,
} satisfies Record<EntityInfoHeaderIcon, typeof LuCheck>;

const styles = {
  root: "flex w-full min-w-0 flex-col gap-6",
  top: "flex flex-wrap items-start justify-between gap-4",
  metadata: "text-xs",
  title: "m-0 text-2xl leading-8 tracking-tight",
  identity: "flex min-w-0 flex-1 basis-72 items-start gap-4",
  marker: "w-3 h-3 shrink-0 rounded-full",
  avatar: "size-14 shrink-0 border",
  avatarSquare: "rounded-lg",
  avatarClickable:
    "cursor-pointer outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50",
  metrics: "grid grid-cols-1 gap-3 sm:grid-cols-[repeat(auto-fit,minmax(10rem,1fr))]",
};

function Icon({ name }: { name?: IEntityInfoHeaderIconProp }) {
  if (!name) {
    return null;
  }
  if (typeof name === "string" && name in icons) {
    const Component = icons[name as EntityInfoHeaderIcon];
    return <Component />;
  }
  return <>{name}</>;
}

export function EntityInfoHeader({
  title,
  titlePrefix,
  titleTestId,
  subtitle,
  statuses = [],
  badges,
  audit,
  metadata = [],
  avatar,
  markerColor,
  identifiers = [],
  description,
  metrics = [],
  metricsControl,
  actionsExtra,
  quickActions = [],
  actions = [],
  actionsTestId,
  "data-testid": dataTestId,
}: IEntityInfoHeaderProps) {
  const adminIntl = useIntl();
  const copyAdminUrl = useCopyAdminUrl();
  const [copiedAction, setCopiedAction] = useState<{ key: string } | null>(null);

  useEffect(() => {
    if (!copiedAction) {
      return;
    }
    const timer = window.setTimeout(() => setCopiedAction(null), 1500);
    return () => window.clearTimeout(timer);
  }, [copiedAction]);

  const handleCopyAdminUrl = async (key: string) => {
    try {
      await copyAdminUrl();
      setCopiedAction({ key });
    } catch (error) {
      console.error("[EntityInfoHeader] Could not copy URL", error);
    }
  };

  const [primaryAction, ...menuActions] = actions;
  const menuItems: ActionMenuItem[] = menuActions.flatMap((action) => [
    ...(action.dividerBefore ? [{ type: "divider" as const }] : []),
    {
      key: action.key,
      label: action.label,
      icon: action.icon ? <Icon name={action.icon} /> : undefined,
      "data-testid": action.testId,
      danger: action.danger,
      disabled: action.disabled,
      onClick: action.onSelect,
    },
  ]);

  const visibleMetrics = metrics.filter(
    (metric) => metric.loading || (metric.value !== null && metric.value !== undefined),
  );

  const statusBadges = statuses.map((status) => {
    const badge = (
      <Badge variant={status.variant ?? "muted"} key={status.key} data-testid={status.testId}>
        <Icon name={status.icon} />
        {status.label}
      </Badge>
    );
    return status.tooltip ? (
      <Tooltip key={status.key}>
        <TooltipTrigger asChild>
          <span className="inline-flex">{badge}</span>
        </TooltipTrigger>
        <TooltipContent>{status.tooltip}</TooltipContent>
      </Tooltip>
    ) : (
      badge
    );
  });

  return (
    <header aria-label={title} className={styles.root} data-testid={dataTestId}>
      <div className={styles.top}>
        <div className={styles.identity}>
          {avatar ? (
            <Avatar
              className={cn(
                styles.avatar,
                avatar.shape === "square" && styles.avatarSquare,
                avatar.onClick && styles.avatarClickable,
              )}
              onClick={avatar.onClick}
              {...(avatar.onClick
                ? {
                    role: "button",
                    tabIndex: 0,
                    "aria-label": primaryAction?.label,
                    onKeyDown: (event: KeyboardEvent<HTMLElement>) => {
                      if (event.key === "Enter" || event.key === " ") {
                        event.preventDefault();
                        avatar.onClick?.();
                      }
                    },
                  }
                : {})}
              data-testid={avatar.testId}
            >
              <AvatarImage src={avatar.src ?? undefined} />
              <AvatarFallback
                className={cn(
                  "text-lg text-muted-foreground",
                  avatar.shape === "square" && styles.avatarSquare,
                )}
              >
                {avatar.fallback ? avatar.fallback : <Icon name={avatar.icon} />}
              </AvatarFallback>
            </Avatar>
          ) : null}
          <div className="flex min-w-0 flex-col gap-1">
            <div className="flex flex-wrap items-center gap-2">
              {markerColor ? (
                <span aria-hidden className={styles.marker} style={{ background: markerColor }} />
              ) : null}
              {titlePrefix}
              <Title level={1} truncate className={styles.title} data-testid={titleTestId}>
                {title}
              </Title>
              {statusBadges}
              {badges}
            </div>
            {subtitle ? <Text tone="secondary">{subtitle}</Text> : null}
            {identifiers.length || quickActions.length ? (
              <div className="flex flex-wrap items-center gap-2">
                {identifiers.map((item) => (
                  <span key={item.key} className="inline-flex items-center gap-1">
                    {item.label ? <Text tone="secondary">{item.label}</Text> : null}
                    <CopyableChip
                      label={item.label}
                      value={item.value}
                      displayValue={item.displayValue}
                      mono={item.mono}
                      data-testid={item.testId}
                    />
                  </span>
                ))}
                {quickActions.map((action) => (
                  <Button
                    key={action.key}
                    variant="ghost"
                    size="xs"
                    type="button"
                    disabled={action.disabled}
                    onClick={
                      action.kind === "copy-admin-url"
                        ? () => void handleCopyAdminUrl(action.key)
                        : action.onSelect
                    }
                    data-testid={action.testId}
                  >
                    <Icon name={copiedAction?.key === action.key ? "check" : action.icon} />
                    {action.label}
                  </Button>
                ))}
              </div>
            ) : null}
            {audit || metadata.length ? (
              <div className="flex flex-wrap items-center gap-2">
                {audit ? (
                  <EntityAuditMetadata
                    entityId={audit.entityId}
                    fallbackOccurredAt={audit.occurredAt}
                    fallbackVerb={audit.verb}
                    className={styles.metadata}
                  />
                ) : null}
                {metadata.map((item, index) => (
                  <Text tone="secondary" key={`${index}-${item}`} className={styles.metadata}>
                    {item}
                  </Text>
                ))}
              </div>
            ) : null}
          </div>
        </div>
        {actionsExtra || primaryAction ? (
          <div className="flex flex-none flex-wrap items-center gap-2">
            {actionsExtra}
            {primaryAction ? (
              <Button
                variant={primaryAction.danger ? "destructive" : "outline"}
                type="button"
                disabled={primaryAction.disabled}
                onClick={primaryAction.onSelect}
                data-testid={primaryAction.testId}
              >
                <Icon name={primaryAction.icon} />
                {primaryAction.label}
              </Button>
            ) : null}
            {menuItems.length ? (
              <ActionMenu items={menuItems} align="end">
                <Button
                  variant="outline"
                  size="icon"
                  type="button"
                  aria-label={adminIntl.formatMessage({
                    id: "admin.core.entityInfoHeader.actions",
                  })}
                  data-testid={actionsTestId}
                >
                  <LuEllipsis />
                </Button>
              </ActionMenu>
            ) : null}
          </div>
        ) : null}
      </div>
      {description ? (
        <Paragraph tone="secondary" lines={2} className="m-0">
          {description}
        </Paragraph>
      ) : null}
      {visibleMetrics.length ? (
        <>
          {metricsControl ? (
            <div className="flex items-center justify-between gap-3">
              <SegmentedControl
                size="sm"
                value={metricsControl.value}
                onChange={(value) => metricsControl.onChange(String(value))}
                options={metricsControl.periods.map((period) => ({
                  value: period.value,
                  label: formatAdminMessage(adminIntl, period.label),
                }))}
              />
              {metricsControl.onCompareChange ? (
                <div className="flex gap-2 items-center">
                  <Text tone="secondary">
                    <FormattedMessage id="admin.core.entityInfoHeader.compare" />
                  </Text>
                  <Switch
                    onCheckedChange={metricsControl.onCompareChange}
                    checked={metricsControl.compareEnabled}
                  />
                </div>
              ) : null}
            </div>
          ) : null}
          <div className={styles.metrics}>
            {visibleMetrics.map((metric) => (
              <KPITile
                key={metric.key}
                label={metric.label}
                value={metric.value ?? undefined}
                loading={metric.loading}
                trend={metric.trend}
                trendSuffix={metric.trendSuffix}
                tooltip={metric.tooltip}
                dataTestId={metric.testId}
              />
            ))}
          </div>
        </>
      ) : null}
    </header>
  );
}
