"use client";

import { Avatar, Button, Flex, Popover, Typography } from "antd";
import { createStyles } from "antd-style";
import { AuditAction, AuditActorType } from "@/graphql/types";
import { useLatestAuditEntry } from "../hooks/use-latest-audit-entry";
import { FormattedMessage } from "react-intl";
import { IntlScopeBoundary } from "@/localization";

const useStyles = createStyles(({ token }) => ({
  metadata: {
    fontSize: token.fontSizeSM,
  },
  actorButton: {
    height: "auto",
    padding: 0,
    fontSize: "inherit",
  },
  popover: {
    minWidth: 220,
    paddingBlock: token.paddingXXS,
  },
  avatar: {
    flexShrink: 0,
    backgroundColor: token.purple2,
    color: token.purple6,
  },
  actorName: {
    display: "block",
  },
  actorDetail: {
    display: "block",
    fontSize: token.fontSizeSM,
  },
}));

export interface EntityAuditMetadataProps {
  entityId: string | null | undefined;
  fallbackOccurredAt?: Date | string | null;
  fallbackVerb?: string;
  className?: string;
}

function formatDate(value: Date | string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}

function humanize(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function EntityAuditMetadataContent({
  entityId,
  fallbackOccurredAt,
  fallbackVerb = "Updated",
  className,
}: EntityAuditMetadataProps) {
  const { styles, cx } = useStyles();
  const { entry } = useLatestAuditEntry(entityId);
  const auditEntry = entry?.__typename === "AuditEntry" ? entry : null;
  const occurredAt = auditEntry?.occurredAt ?? fallbackOccurredAt;

  if (!occurredAt) {
    return null;
  }

  const verb = auditEntry
    ? auditEntry.action === AuditAction.Create
      ? "Created"
      : "Updated"
    : fallbackVerb;
  if (!auditEntry) {
    return (
      <Typography.Text type="secondary" className={cx(styles.metadata, className)}>
        {verb} {formatDate(occurredAt)}
      </Typography.Text>
    );
  }

  const user = auditEntry.actor.user;
  const userName = [user?.firstName, user?.lastName].filter(Boolean).join(" ").trim();
  const actorLabel =
    auditEntry.actor.type === AuditActorType.User
      ? userName || "Administrator"
      : auditEntry.actor.type === AuditActorType.Service
        ? `${humanize(auditEntry.source.service)} service`
        : "System";
  const actorDetail =
    auditEntry.actor.type === AuditActorType.User
      ? user?.email || "Admin user"
      : auditEntry.actor.type === AuditActorType.Service
        ? auditEntry.source.service
        : "Automated system action";
  const actor = (
    <Flex align="center" gap={12} className={styles.popover}>
      <Avatar size={40} src={user?.avatar?.url} className={styles.avatar}>
        {actorLabel.slice(0, 1).toUpperCase()}
      </Avatar>
      <div>
        <Typography.Text strong className={styles.actorName}>
          {actorLabel}
        </Typography.Text>
        <Typography.Text type="secondary" className={styles.actorDetail}>
          {actorDetail}
        </Typography.Text>
      </div>
    </Flex>
  );

  return (
    <Typography.Text type="secondary" className={cx(styles.metadata, className)}>
      {verb} {formatDate(occurredAt)} <FormattedMessage id="admin.system.entityAuditMetadata.by" />{" "}
      <Popover content={actor} placement="bottom" arrow={false}>
        <Button variant="text" color="primary" className={styles.actorButton}>
          {actorLabel}
        </Button>
      </Popover>
    </Typography.Text>
  );
}

export function EntityAuditMetadata(props: EntityAuditMetadataProps) {
  return (
    <IntlScopeBoundary scopes={["system"]}>
      <EntityAuditMetadataContent {...props} />
    </IntlScopeBoundary>
  );
}
