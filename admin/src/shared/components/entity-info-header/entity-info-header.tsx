"use client";

import { useEffect, useState, type KeyboardEvent, type ReactNode } from "react";
import {
  Avatar,
  Button,
  Divider,
  Dropdown,
  Flex,
  Segmented,
  Switch,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { MenuProps } from "antd";
import { createStyles } from "antd-style";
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
import { Section } from "zaytra/admin";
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
  color?: string;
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
  key: "id" | "handle" | "code";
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

const useStyles = createStyles(({ token }) => ({
  status: { margin: 0, fontWeight: 500 },
  metadata: { fontSize: token.fontSizeSM },
  actionButton: { padding: 0 },
  title: { margin: 0 },
  identity: { flex: 1, minWidth: 0 },
  marker: { width: 12, height: 12, flexShrink: 0, borderRadius: "50%" },
  avatar: { flexShrink: 0 },
  divider: { marginBlock: token.margin },
  avatarClickable: { cursor: "pointer" },
}));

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

  const { styles, cx } = useStyles();
  const menuItems: MenuProps["items"] = actions.flatMap((action) => [
    ...(action.dividerBefore ? [{ type: "divider" as const }] : []),
    {
      key: action.key,
      label: action.testId ? <span data-testid={action.testId}>{action.label}</span> : action.label,
      danger: action.danger,
      disabled: action.disabled,
      onClick: action.onSelect,
    },
  ]);

  const visibleMetrics = metrics.filter(
    (metric) => metric.loading || (metric.value !== null && metric.value !== undefined),
  );

  const headerMeta =
    statuses.length || audit || metadata.length ? (
      <Flex align="center" gap={8} wrap="wrap">
        {statuses.map((status) => {
          const tag = (
            <Tag
              key={status.key}
              variant="outlined"
              color={status.color}
              icon={<Icon name={status.icon} />}
              className={styles.status}
              data-testid={status.testId}
            >
              {status.label}
            </Tag>
          );
          return status.tooltip ? (
            <Tooltip key={status.key} title={status.tooltip}>
              {tag}
            </Tooltip>
          ) : (
            tag
          );
        })}
        {audit ? (
          <EntityAuditMetadata
            entityId={audit.entityId}
            fallbackOccurredAt={audit.occurredAt}
            fallbackVerb={audit.verb}
            className={styles.metadata}
          />
        ) : null}
        {metadata.map((item, index) => (
          <Typography.Text key={`${index}-${item}`} type="secondary" className={styles.metadata}>
            {item}
          </Typography.Text>
        ))}
      </Flex>
    ) : undefined;

  return (
    <Section
      testId={dataTestId}
      aria-label={title}
      extra={headerMeta}
      actions={
        actionsExtra || quickActions.length || actions.length ? (
          <Flex align="center" gap={8} wrap="wrap">
            {actionsExtra}
            {quickActions.map((action) => (
              <Tooltip key={action.key} title={action.label}>
                <Button
                  variant="text"
                  color="default"
                  size="small"
                  icon={<Icon name={copiedAction?.key === action.key ? "check" : action.icon} />}
                  disabled={action.disabled}
                  onClick={
                    action.kind === "copy-admin-url"
                      ? () => void handleCopyAdminUrl(action.key)
                      : action.onSelect
                  }
                  className={styles.actionButton}
                  data-testid={action.testId}
                  aria-label={action.label}
                />
              </Tooltip>
            ))}
            {actions.length ? (
              <Dropdown menu={{ items: menuItems }} trigger={["click"]}>
                <Button
                  size="small"
                  icon={<LuEllipsis />}
                  aria-label={adminIntl.formatMessage({
                    id: "admin.core.entityInfoHeader.actions",
                  })}
                  data-testid={actionsTestId}
                />
              </Dropdown>
            ) : null}
          </Flex>
        ) : undefined
      }
    >
      <Flex gap={avatar ? 16 : 0} align="flex-start">
        {avatar ? (
          <Avatar
            size={64}
            src={avatar.src}
            icon={<Icon name={avatar.icon} />}
            className={cx(styles.avatar, avatar.onClick && styles.avatarClickable)}
            onClick={avatar.onClick}
            {...(avatar.onClick
              ? {
                  role: "button",
                  tabIndex: 0,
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
            {avatar.fallback}
          </Avatar>
        ) : null}
        <Flex vertical gap={8} className={styles.identity}>
          <Flex align="center" gap={8}>
            {markerColor ? (
              <span aria-hidden className={styles.marker} style={{ background: markerColor }} />
            ) : null}
            {titlePrefix}
            <Typography.Title
              level={3}
              ellipsis={{ rows: 2, tooltip: title }}
              className={styles.title}
              data-testid={titleTestId}
            >
              {title}
            </Typography.Title>
          </Flex>
          {subtitle ? <Typography.Text type="secondary">{subtitle}</Typography.Text> : null}
          {identifiers.length ? (
            <Flex align="center" gap={12} wrap="wrap">
              {identifiers.map((item) => (
                <CopyableChip
                  key={item.key}
                  label={item.label}
                  value={item.value}
                  displayValue={item.displayValue}
                  mono={item.mono}
                  data-testid={item.testId}
                />
              ))}
            </Flex>
          ) : null}
        </Flex>
      </Flex>

      {description ? (
        <>
          <Divider className={styles.divider} />
          <Typography.Paragraph type="secondary" ellipsis={{ rows: 2 }} style={{ margin: 0 }}>
            {description}
          </Typography.Paragraph>
        </>
      ) : null}
      {visibleMetrics.length ? (
        <>
          <Divider className={styles.divider} />
          {metricsControl ? (
            <Flex align="center" justify="space-between" gap={12} style={{ marginBottom: 12 }}>
              <Segmented
                size="small"
                value={metricsControl.value}
                onChange={(value) => metricsControl.onChange(String(value))}
                options={metricsControl.periods.map((period) => ({
                  value: period.value,
                  label: formatAdminMessage(adminIntl, period.label),
                }))}
              />
              {metricsControl.onCompareChange ? (
                <Flex align="center" gap={8}>
                  <Typography.Text type="secondary">
                    <FormattedMessage id="admin.core.entityInfoHeader.compare" />
                  </Typography.Text>
                  <Switch
                    checked={metricsControl.compareEnabled}
                    onChange={metricsControl.onCompareChange}
                  />
                </Flex>
              ) : null}
            </Flex>
          ) : null}
          <Flex gap={12} wrap="wrap">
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
          </Flex>
        </>
      ) : null}
    </Section>
  );
}
