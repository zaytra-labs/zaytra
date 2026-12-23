"use client";

import type { AuditTimelineComment } from "../graphql/operation-types";
import { useIntl } from "react-intl";
import {
  Paragraph,
  Text,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "zaytra/admin";

const styles = {
  card: "min-w-0",
  message: "m-0 whitespace-pre-wrap wrap-anywhere",
  author: "text-muted-foreground text-xs",
  timestamp: "text-muted-foreground text-xs tabular-nums",
};

export function AuditCommentCard({ comment }: { comment: AuditTimelineComment }) {
  const adminIntl = useIntl();
  const name = [comment.author.user?.firstName, comment.author.user?.lastName]
    .filter(Boolean)
    .join(" ")
    .trim();
  const label =
    name || adminIntl.formatMessage({ id: "admin.system.auditEventCard.administrator" });
  const timestamp = new Date(comment.createdAt);
  const fullTimestamp = new Intl.DateTimeFormat(adminIntl.locale, {
    dateStyle: "full",
    timeStyle: "long",
  }).format(timestamp);
  const compactTimestamp = new Intl.DateTimeFormat(adminIntl.locale, {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(timestamp);

  return (
    <article className={styles.card} data-testid="audit-comment-card">
      <div className="flex flex-col gap-2">
        <Paragraph className={styles.message}>{comment.message}</Paragraph>
        <div className="flex gap-2 items-center justify-between">
          <div className="flex gap-2 items-center">
            <Avatar className="size-5">
              <AvatarImage src={comment.author.user?.avatar?.url} />
              <AvatarFallback className="text-xs font-medium">
                {label.slice(0, 1).toUpperCase()}
              </AvatarFallback>
            </Avatar>
            <Text className={styles.author}>{label}</Text>
          </div>
          <Tooltip>
            <TooltipTrigger asChild>
              <time className={styles.timestamp} dateTime={comment.createdAt}>
                {compactTimestamp}
              </time>
            </TooltipTrigger>
            <TooltipContent>{fullTimestamp}</TooltipContent>
          </Tooltip>
        </div>
      </div>
    </article>
  );
}
