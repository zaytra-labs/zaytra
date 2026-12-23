"use client";

import { AuditAction, AuditActorType } from "@/graphql/types";
import { useLatestAuditEntry } from "../hooks/use-latest-audit-entry";
import { LuHistory } from "react-icons/lu";
import { useIntl, FormattedMessage } from "react-intl";
import { IntlScopeBoundary } from "@/localization";
import { useAuditActor } from "./use-audit-event";

import {
  cn,
  Text,
  Button,
  Avatar,
  AvatarFallback,
  AvatarImage,
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "zaytra/admin";

const styles = {
  metadata: "text-xs",
  icon: "mr-1.5 inline size-3.5 align-[-2px]",
  actorButton:
    "h-auto p-0 text-[length:inherit] text-primary hover:bg-transparent hover:text-primary/80",
  popover: "min-w-55 py-1",
  avatar: "shrink-0",
  actorName: "block",
  actorDetail: "block text-xs",
};

export interface EntityAuditMetadataProps {
  entityId: string | null | undefined;
  fallbackOccurredAt?: Date | string | null;
  fallbackVerb?: string;
  className?: string;
}

function formatDate(value: Date | string, locale: string): string {
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return String(value);
  }
  return new Intl.DateTimeFormat(locale, {
    month: "short",
    day: "numeric",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
  }).format(date);
}

function EntityAuditMetadataContent({
  entityId,
  fallbackOccurredAt,
  fallbackVerb,
  className,
}: EntityAuditMetadataProps) {
  const intl = useIntl();
  const describeActor = useAuditActor();
  const { entry } = useLatestAuditEntry(entityId);
  const auditEntry = entry?.__typename === "AuditEntry" ? entry : null;
  const occurredAt =
    auditEntry?.applications[0]?.appliedAt ?? auditEntry?.occurredAt ?? fallbackOccurredAt;

  if (!occurredAt) {
    return null;
  }

  const created = intl.formatMessage({ id: "admin.system.page.created" });
  const updated = intl.formatMessage({ id: "admin.system.page.updated" });
  const verb = auditEntry
    ? auditEntry.action === AuditAction.Create
      ? created
      : updated
    : (fallbackVerb ?? updated);
  if (!auditEntry) {
    return (
      <Text tone="secondary" className={cn(styles.metadata, className)}>
        <LuHistory aria-hidden className={styles.icon} />
        {verb} {formatDate(occurredAt, intl.locale)}
      </Text>
    );
  }

  const user = auditEntry.actor.user;
  const actorLabel = describeActor(auditEntry);
  const actorDetail =
    auditEntry.actor.type === AuditActorType.User
      ? user?.email
      : auditEntry.actor.type === AuditActorType.Service
        ? auditEntry.source.service
        : null;
  const actor = (
    <div className={cn("flex gap-3 items-center", styles.popover)}>
      <Avatar className={cn("size-10", styles.avatar)}>
        <AvatarImage src={user?.avatar?.url} />
        <AvatarFallback className="text-xs font-medium">
          {actorLabel.slice(0, 1).toUpperCase()}
        </AvatarFallback>
      </Avatar>
      <div>
        <Text strong className={styles.actorName}>
          {actorLabel}
        </Text>
        {actorDetail ? (
          <Text tone="secondary" className={styles.actorDetail}>
            {actorDetail}
          </Text>
        ) : null}
      </div>
    </div>
  );

  return (
    <Text tone="secondary" className={cn(styles.metadata, className)}>
      <LuHistory aria-hidden className={styles.icon} />
      {verb} {formatDate(occurredAt, intl.locale)}{" "}
      <FormattedMessage id="admin.system.entityAuditMetadata.by" />{" "}
      <Popover>
        <PopoverTrigger asChild>
          <Button variant="ghost" type="button" className={styles.actorButton}>
            {actorLabel}
          </Button>
        </PopoverTrigger>
        <PopoverContent side="bottom" className={cn("w-auto", styles.popover)}>
          {actor}
        </PopoverContent>
      </Popover>
    </Text>
  );
}

export function EntityAuditMetadata(props: EntityAuditMetadataProps) {
  return (
    <IntlScopeBoundary scopes={["system"]}>
      <EntityAuditMetadataContent {...props} />
    </IntlScopeBoundary>
  );
}
