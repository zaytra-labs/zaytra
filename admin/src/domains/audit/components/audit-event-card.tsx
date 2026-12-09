"use client";

import { Tooltip, Typography } from "antd";
import { createStyles } from "antd-style";
import { LuChevronDown as ChevronDownIcon } from "react-icons/lu";
import { CodeEditor } from "@/domains/system/email-templates/components";
import { AuditAction, AuditActorType } from "@/graphql/types";
import type { AuditTimelineEntry } from "../graphql";
import { useIntl } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  card: {
    minWidth: 0,
  },
  details: {
    minWidth: 0,
    "&[open] > summary [data-audit-disclosure]": {
      transform: "rotate(180deg)",
    },
  },
  summary: {
    display: "grid",
    gridTemplateColumns: "minmax(0, 1fr) auto auto",
    alignItems: "center",
    gap: token.marginXS,
    minWidth: 0,
    cursor: "pointer",
    listStyle: "none",
    "&::-webkit-details-marker": {
      display: "none",
    },
  },
  summaryContent: {
    display: "flex",
    flexDirection: "column",
    gap: 2,
    minWidth: 0,
  },
  title: {
    fontSize: token.fontSize,
    fontWeight: token.fontWeightStrong,
  },
  actor: {
    display: "inline-flex",
    alignItems: "center",
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
  },
  timestamp: {
    flex: "0 0 auto",
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
    fontVariantNumeric: "tabular-nums",
  },
  disclosure: {
    flex: "0 0 auto",
    alignSelf: "center",
    width: 16,
    height: 16,
    color: token.colorTextQuaternary,
    transition: `transform ${token.motionDurationMid}`,
  },
  detailsBody: {
    marginTop: token.marginSM,
  },
  payloadEditor: {
    maxHeight: 360,
    overflow: "auto",
  },
}));

const actionConfig = {
  [AuditAction.Create]: { id: "admin.system.auditEventCard.created" },
  [AuditAction.Update]: { id: "admin.system.auditEventCard.updated" },
  [AuditAction.Delete]: { id: "admin.system.auditEventCard.deleted" },
} as const;

const entityConfig: Record<string, string> = {
  Project: "admin.system.auditEventCard.project",
};

function humanize(value: string): string {
  return value
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/[._/-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

function actorLabel(
  entry: AuditTimelineEntry,
  formatMessage: ReturnType<typeof useIntl>["formatMessage"],
): string {
  if (entry.actor.type === AuditActorType.User) {
    const name = [entry.actor.user?.firstName, entry.actor.user?.lastName]
      .filter(Boolean)
      .join(" ")
      .trim();
    return name || formatMessage({ id: "admin.system.auditEventCard.administrator" });
  }
  if (entry.actor.type === AuditActorType.Service) {
    return formatMessage(
      { id: "admin.system.auditEventCard.service" },
      { service: humanize(entry.source.service) },
    );
  }
  return formatMessage({ id: "admin.system.auditEventCard.system" });
}

export function AuditEventCard({ entry }: { entry: AuditTimelineEntry }) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const config = actionConfig[entry.action];
  const verb = adminIntl.formatMessage({ id: config.id });
  const entity = entityConfig[entry.aggregate.type]
    ? adminIntl.formatMessage({ id: entityConfig[entry.aggregate.type] })
    : humanize(entry.aggregate.type);
  const summary = adminIntl.formatMessage(
    { id: "admin.system.auditEventCard.value0Value1" },
    { value0: verb, value1: entity },
  );
  const actor = actorLabel(entry, adminIntl.formatMessage);
  const timestamp = new Date(entry.occurredAt);
  const fullTimestamp = new Intl.DateTimeFormat(adminIntl.locale, {
    dateStyle: "full",
    timeStyle: "long",
  }).format(timestamp);
  const compactTimestamp = new Intl.DateTimeFormat(adminIntl.locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);
  const payload = JSON.stringify(entry.payload, null, 2);
  const eventSummary = (
    <>
      <span className={styles.summaryContent}>
        <Typography.Text className={styles.title} data-testid="audit-event-title">
          {summary}
        </Typography.Text>
        <span className={styles.actor}>
          <Typography.Text type="secondary" data-testid="audit-event-actor">
            {actor}
          </Typography.Text>
        </span>
      </span>
      <Tooltip title={fullTimestamp}>
        <time
          className={styles.timestamp}
          data-testid="audit-event-timestamp"
          dateTime={entry.occurredAt}
        >
          {compactTimestamp}
        </time>
      </Tooltip>
    </>
  );

  return (
    <article
      className={styles.card}
      aria-label={summary}
      data-audit-action={entry.action}
      data-audit-command={entry.command}
      data-audit-entity-id={entry.aggregate.id}
      data-audit-entity-type={entry.aggregate.type}
      data-testid="audit-event-card"
    >
      <details className={styles.details} data-testid="audit-event-details">
        <summary className={styles.summary} data-testid="audit-event-summary">
          {eventSummary}
          <ChevronDownIcon aria-hidden className={styles.disclosure} data-audit-disclosure />
        </summary>
        <div className={styles.detailsBody}>
          <div
            className={styles.payloadEditor}
            data-audit-payload={payload}
            data-testid="audit-event-payload"
          >
            <CodeEditor
              ariaLabel={adminIntl.formatMessage({
                id: "admin.system.auditEventCard.auditEventPayload",
              })}
              dataTestId="audit-event-payload-code-editor"
              height="240px"
              language="json"
              minHeight="160px"
              onChange={() => {}}
              readOnly
              value={payload}
              wordWrap={false}
            />
          </div>
        </div>
      </details>
    </article>
  );
}
