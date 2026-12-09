"use client";

import type { ReactNode } from "react";
import { Badge, Button, Flex, Skeleton, Timeline, Typography, theme } from "antd";
import { ErrorState } from "zaytra/admin";
import { createStyles } from "antd-style";
import type { ApiAuditEntryWhereInput } from "@/graphql/types";
import { IntlScopeBoundary } from "@/localization";
import { useAuditTimeline } from "../hooks";
import { useAuditLogModal } from "../modals";
import { AuditEventCard } from "./audit-event-card";
import { AuditCommentCard } from "./audit-comment-card";
import { useIntl, FormattedMessage } from "react-intl";

export type AuditTimelineQueryResult = ReturnType<typeof useAuditTimeline>;

const useStyles = createStyles(({ token }) => ({
  container: {
    width: "100%",
    marginTop: token.marginLG,
    paddingBottom: 64,
  },
  header: {
    paddingBottom: token.paddingXS,
    borderBottom: `1px solid ${token.colorBorderSecondary}`,
  },
  title: {
    fontSize: token.fontSizeLG,
  },
  body: {
    position: "relative",
    overflow: "hidden",
    paddingBlock: `${token.paddingXS}px ${token.padding}px`,
    paddingInlineStart: token.padding,
    paddingInlineEnd: 0,
  },
  timeline: {
    marginTop: token.margin,
    marginBottom: 0,
    "& .ant-timeline-item:first-child .ant-timeline-item-icon::before": {
      position: "absolute",
      top: "-100vh",
      insetInlineStart: "50%",
      bottom: "50%",
      width: token.lineWidthBold,
      background: token.colorSplit,
      transform: "translateX(-50%)",
      content: '""',
    },
  },
  dateItem: {
    height: "32px !important",
    minHeight: "32px !important",
    maxHeight: 32,
    paddingBottom: "0 !important",
    "& .ant-timeline-item-icon": {
      border: "0 !important",
      background: "transparent !important",
      boxShadow: "none !important",
    },
    "& .ant-timeline-item-icon > span": {
      display: "none",
    },
  },
  dateLabel: {
    color: token.colorPrimary,
    fontSize: token.fontSizeSM,
    lineHeight: "32px",
  },
  footer: {
    position: "relative",
    zIndex: 1,
    marginTop: token.margin,
    paddingTop: token.padding,
    borderTop: `1px solid ${token.colorBorderSecondary}`,
    background: token.colorBgContainer,
  },
  showMoreFooter: {
    marginTop: token.marginXS,
  },
  showMoreButton: {
    paddingInline: 0,
    background: "transparent !important",
    boxShadow: "none !important",
  },
  state: {
    padding: `${token.paddingXL}px ${token.padding}px`,
  },
}));

export interface AuditTimelineProps {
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

function AuditTimelineContent({
  entityId = null,
  entityName = null,
  pageSize = entityId ? 3 : 20,
  title,
  where = null,
  queryResult,
  showMoreInModal = !!entityId,
}: AuditTimelineProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const { token } = theme.useToken();
  const { push: openAuditLog } = useAuditLogModal();
  const internalQuery = useAuditTimeline({
    entityId,
    pageSize,
    where,
    skip: queryResult !== undefined,
  });
  const query = queryResult ?? internalQuery;
  const timelineItems = query.entries.flatMap((entry, index) => {
    const timestamp = entry.__typename === "AuditComment" ? entry.createdAt : entry.occurredAt;
    const occurredAt = new Date(timestamp);
    const dayKey = calendarDayKey(occurredAt);
    const previousEntry = query.entries[index - 1];
    const previousTimestamp =
      previousEntry?.__typename === "AuditComment"
        ? previousEntry.createdAt
        : previousEntry?.occurredAt;
    const startsNewDay =
      !previousTimestamp || calendarDayKey(new Date(previousTimestamp)) !== dayKey;
    const eventItem = {
      key: entry.id,
      color: token.colorPrimary,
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
        icon: <span aria-hidden />,
        content: (
          <Typography.Text className={styles.dateLabel}>
            <time
              data-audit-date={dayKey}
              data-testid="audit-timeline-date-separator"
              dateTime={timestamp}
            >
              {calendarDayLabel(
                occurredAt,
                () => adminIntl.formatMessage({ id: "admin.system.auditTimeline.today" }),
                adminIntl.locale,
              )}
            </time>
          </Typography.Text>
        ),
      },
      eventItem,
    ];
  });
  let content: ReactNode;

  if (query.loading) {
    content = (
      <Flex
        className={styles.state}
        vertical
        gap={16}
        aria-label={adminIntl.formatMessage({
          id: "admin.system.auditTimeline.loadingActivity",
        })}
        data-testid="audit-timeline-loading"
      >
        <Skeleton active paragraph={{ rows: 3 }} title={false} />
        <Skeleton active paragraph={{ rows: 2 }} title={false} />
      </Flex>
    );
  } else if (query.error) {
    content = (
      <div className={styles.state} data-testid="audit-timeline-error">
        <ErrorState
          onRetry={() => void query.refetch()}
          description={
            <FormattedMessage id="admin.system.auditTimeline.theExistingDetailsRemainAvailableTryLoadin" />
          }
          title={<FormattedMessage id="admin.system.auditTimeline.activityCouldNotBeLoaded" />}
          testId="audit-timeline-error-state"
        />
      </div>
    );
  } else if (query.entries.length) {
    content = (
      <div className={styles.body} data-testid="audit-timeline-events">
        <Timeline className={styles.timeline} items={timelineItems} />
        {query.hasMore ? (
          <Flex
            className={showMoreInModal && entityId ? styles.showMoreFooter : styles.footer}
            justify={showMoreInModal && entityId ? "flex-start" : "center"}
          >
            {showMoreInModal && entityId ? (
              <Button
                className={styles.showMoreButton}
                data-testid="audit-timeline-show-more"
                onClick={() =>
                  openAuditLog({ entityId, entityName: entityName?.trim() || entityId })
                }
                type="link"
              >
                <FormattedMessage id="admin.system.auditTimeline.showMore" />
              </Button>
            ) : (
              <Button
                data-testid="audit-timeline-load-older"
                loading={query.loadingMore}
                onClick={() => void query.loadMore()}
              >
                <FormattedMessage id="admin.system.auditTimeline.loadOlderEvents" />
              </Button>
            )}
          </Flex>
        ) : null}
      </div>
    );
  } else {
    content = null;
  }

  return (
    <section
      className={styles.container}
      data-audit-entity-id={entityId ?? undefined}
      data-testid={entityId ? "entity-audit-timeline" : "audit-log-timeline"}
    >
      <Flex className={styles.header} align="center" gap={12}>
        <Flex align="center" gap={8}>
          <Typography.Text className={styles.title} strong>
            {title ??
              adminIntl.formatMessage({
                id: entityId
                  ? "admin.system.auditTimeline.activity"
                  : "admin.system.auditTimeline.auditLog",
              })}
          </Typography.Text>
          <Badge
            color={token.colorPrimary}
            count={query.totalCount}
            overflowCount={9999}
            showZero
          />
        </Flex>
      </Flex>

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
