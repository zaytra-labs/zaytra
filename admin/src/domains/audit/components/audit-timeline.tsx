"use client";

import { useId, type ReactNode } from "react";
import { CombinedGraphQLErrors } from "@apollo/client/errors";
import { Timeline } from "@/ui-kit/timeline";
import { Badge, Button, cn, EmptyState, ErrorState, SkeletonParagraph, Text } from "zaytra/admin";
import type { ApiAuditEntryWhereInput } from "@/graphql/types";
import { IntlScopeBoundary } from "@/localization";
import { CommentComposer } from "./comment-composer";
import { useAuditTimeline } from "../hooks";
import { useAuditLogModal } from "../modals";
import type { AuditTimelineEntry, AuditTimelineItem } from "../graphql";
import { AuditEventCard } from "./audit-event-card";
import { AuditEventTable } from "./audit-event-table";
import { auditEventTime } from "./use-audit-event";
import { AuditCommentCard } from "./audit-comment-card";
import { useIntl, FormattedMessage } from "react-intl";

export type AuditTimelineQueryResult = ReturnType<typeof useAuditTimeline>;

const styles = {
  container: "flex w-full flex-col gap-4",
  title: "font-semibold",
  day: "flex flex-col gap-2",
  body: "relative overflow-hidden pt-2 pb-4 ps-4 pe-0",
  timeline: "mt-4 mb-0",
  dateItem: "h-8 pb-0",
  dateLabel: "text-muted-foreground text-xs leading-[32px]",
  dayLabel: "text-sm text-muted-foreground",
  footer: "relative z-[1] flex justify-center pt-4",
  showMoreFooter: "mt-2 flex",
  showMoreButton: "px-0 bg-transparent! shadow-none!",
  state: "py-8 px-4",
};

export interface AuditTimelineProps {
  organization?: boolean;
  entityId?: string | null;
  entityName?: string | null;
  pageSize?: number;
  title?: string;
  where?: ApiAuditEntryWhereInput | null;
  queryResult?: AuditTimelineQueryResult;
  showMoreInModal?: boolean;
}

function calendarDayKey(date: Date): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function calendarDayLabel(date: Date, formatToday: () => string, locale: string): string {
  if (calendarDayKey(date) === calendarDayKey(new Date())) {
    return formatToday();
  }
  return new Intl.DateTimeFormat(locale, { dateStyle: "long" }).format(date);
}

function itemTime(item: AuditTimelineItem): string {
  return item.__typename === "AuditComment" ? item.createdAt : auditEventTime(item);
}

/** Events in the order of the log, split by the calendar day of the viewer. */
function groupByDay(items: readonly AuditTimelineItem[]) {
  const days: { key: string; date: Date; entries: AuditTimelineEntry[] }[] = [];
  for (const item of items) {
    // Comments belong to one entity and are shown in its own activity.
    if (item.__typename === "AuditComment") {
      continue;
    }
    const date = new Date(auditEventTime(item));
    const key = calendarDayKey(date);
    const last = days.at(-1);
    if (last?.key === key) {
      last.entries.push(item);
    } else {
      days.push({ key, date, entries: [item] });
    }
  }
  return days;
}

function AuditTimelineContent({
  organization = false,
  entityId = null,
  entityName = null,
  pageSize = entityId ? 3 : 20,
  title,
  where = null,
  queryResult,
  showMoreInModal = !!entityId,
}: AuditTimelineProps) {
  const adminIntl = useIntl();
  const baseId = useId();
  const { push: openAuditLog } = useAuditLogModal();
  const internalQuery = useAuditTimeline({
    organization,
    entityId,
    pageSize,
    where,
    skip: queryResult !== undefined,
  });
  const query = queryResult ?? internalQuery;
  const formatDay = (date: Date) =>
    calendarDayLabel(
      date,
      () => adminIntl.formatMessage({ id: "admin.system.auditTimeline.today" }),
      adminIntl.locale,
    );
  const timelineItems = query.entries.flatMap((entry, index) => {
    const timestamp = itemTime(entry);
    const occurredAt = new Date(timestamp);
    const dayKey = calendarDayKey(occurredAt);
    const previousEntry = query.entries[index - 1];
    const previousTimestamp = previousEntry && itemTime(previousEntry);
    const startsNewDay =
      !previousTimestamp || calendarDayKey(new Date(previousTimestamp)) !== dayKey;
    const eventItem = {
      key: entry.id,
      variant: "default" as const,
      content:
        entry.__typename === "AuditComment" ? (
          <AuditCommentCard comment={entry} />
        ) : (
          <AuditEventCard entry={entry} />
        ),
    };

    if (!startsNewDay) {
      return [eventItem];
    }

    return [
      {
        key: `date-${dayKey}`,
        className: styles.dateItem,
        dot: false,
        content: (
          <Text className={styles.dateLabel}>
            <time
              data-audit-date={dayKey}
              data-testid="audit-timeline-date-separator"
              dateTime={timestamp}
            >
              {formatDay(occurredAt)}
            </time>
          </Text>
        ),
      },
      eventItem,
    ];
  });
  let content: ReactNode;

  if (query.loading) {
    content = (
      <div
        className={cn("flex flex-col gap-4", styles.state)}
        aria-label={adminIntl.formatMessage({
          id: "admin.system.auditTimeline.loadingActivity",
        })}
        data-testid="audit-timeline-loading"
      >
        <SkeletonParagraph rows={3} title={false} />
        <SkeletonParagraph rows={2} title={false} />
      </div>
    );
  } else if (query.error) {
    const denied =
      CombinedGraphQLErrors.is(query.error) &&
      query.error.errors.some((error) => error.extensions?.code === "FORBIDDEN");
    content = (
      <div className={styles.state} data-testid="audit-timeline-error">
        <ErrorState
          onRetry={denied ? undefined : () => void query.refetch()}
          description={
            <FormattedMessage
              id={
                denied
                  ? "admin.auth.session.denied"
                  : "admin.system.auditTimeline.theExistingDetailsRemainAvailableTryLoadin"
              }
            />
          }
          title={<FormattedMessage id="admin.system.auditTimeline.activityCouldNotBeLoaded" />}
          testId="audit-timeline-error-state"
        />
      </div>
    );
  } else if (query.entries.length) {
    content = (
      <div className={entityId ? styles.body : undefined} data-testid="audit-timeline-events">
        {entityId ? (
          <Timeline className={styles.timeline} items={timelineItems} leadingLine />
        ) : (
          <div className="flex flex-col gap-6">
            {groupByDay(query.entries).map((day) => (
              <div key={`${day.key}-${day.entries[0].id}`} className={styles.day}>
                <Text id={`${baseId}-${day.entries[0].id}`} className={styles.dayLabel}>
                  <time
                    data-audit-date={day.key}
                    data-testid="audit-timeline-date-separator"
                    dateTime={day.date.toISOString()}
                  >
                    {formatDay(day.date)}
                  </time>
                </Text>
                <AuditEventTable
                  entries={day.entries}
                  labelledBy={`${baseId}-${day.entries[0].id}`}
                />
              </div>
            ))}
          </div>
        )}
        {query.hasMore ? (
          showMoreInModal && entityId ? (
            <div className={styles.showMoreFooter}>
              <Button
                variant="link"
                type="button"
                className={cn("h-auto px-0", styles.showMoreButton)}
                data-testid="audit-timeline-show-more"
                onClick={() =>
                  openAuditLog({ entityId, entityName: entityName?.trim() || entityId })
                }
              >
                <FormattedMessage id="admin.system.auditTimeline.showMore" />
              </Button>
            </div>
          ) : (
            <div className={styles.footer}>
              <Button
                variant="outline"
                type="button"
                data-testid="audit-timeline-load-older"
                loading={query.loadingMore}
                onClick={() => void query.loadMore()}
              >
                <FormattedMessage id="admin.system.auditTimeline.loadOlderEvents" />
              </Button>
            </div>
          )
        ) : null}
      </div>
    );
  } else {
    content = entityId ? null : (
      <EmptyState title={<FormattedMessage id="admin.system.auditTimeline.empty" />} />
    );
  }

  return (
    <section
      className={styles.container}
      data-audit-entity-id={entityId ?? undefined}
      data-testid={entityId ? "entity-audit-timeline" : "audit-log-timeline"}
    >
      <div className="flex items-center gap-2">
        <Text strong role="heading" aria-level={2} className={styles.title}>
          {title ??
            adminIntl.formatMessage({
              id: entityId
                ? "admin.system.auditTimeline.activity"
                : "admin.system.auditTimeline.auditLog",
            })}
        </Text>
        <Badge variant="secondary" className="tabular-nums">
          {query.totalCount}
        </Badge>
      </div>

      {entityId && query.canComment && !query.loading && !query.error && (
        <CommentComposer key={entityId} entityId={entityId} refresh={query.refetch} />
      )}
      {content}
    </section>
  );
}

export function AuditTimeline(props: AuditTimelineProps) {
  return (
    <IntlScopeBoundary scopes={["system"]}>
      <AuditTimelineContent {...props} />
    </IntlScopeBoundary>
  );
}
