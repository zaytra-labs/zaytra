"use client";

import { LuChevronDown as ChevronDownIcon } from "react-icons/lu";
import { Text } from "zaytra/admin";
import type { AuditTimelineEntry } from "../graphql";
import { AuditEventDetails } from "./audit-event-details";
import { AuditEventTime } from "./audit-event-time";
import { useAuditEvent } from "./use-audit-event";

const styles = {
  card: "min-w-0",
  details: "min-w-0 [&[open]_>_summary_[data-audit-disclosure]]:[transform:rotate(180deg)]",
  summary:
    "grid grid-cols-[minmax(0,_1fr)_auto_auto] items-center gap-2 min-w-0 cursor-pointer list-none rounded-sm outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden",
  summaryContent: "flex flex-col gap-0.5 min-w-0",
  title: "inline-block text-sm font-medium first-letter:uppercase",
  actor: "text-xs",
  timestamp: "flex-none text-xs text-muted-foreground",
  disclosure:
    "flex-none self-center w-4 h-4 text-muted-foreground/60 transition-transform duration-200",
  detailsBody: "mt-3",
};

/** One event in the activity of an entity: the summary line opens the recorded details. */
export function AuditEventCard({ entry }: { entry: AuditTimelineEntry }) {
  const { summary, actor, timestamp } = useAuditEvent()(entry);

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
          <span className={styles.summaryContent}>
            <Text className={styles.title} data-testid="audit-event-title">
              {summary}
            </Text>
            <Text tone="secondary" className={styles.actor} data-testid="audit-event-actor">
              {actor}
            </Text>
          </span>
          <AuditEventTime timestamp={timestamp} className={styles.timestamp} />
          <ChevronDownIcon aria-hidden className={styles.disclosure} data-audit-disclosure />
        </summary>
        <div className={styles.detailsBody}>
          <AuditEventDetails entry={entry} />
        </div>
      </details>
    </article>
  );
}
