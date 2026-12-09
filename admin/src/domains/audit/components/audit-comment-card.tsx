"use client";

import { Avatar, Flex, Tooltip, Typography } from "antd";
import { createStyles } from "antd-style";
import type { AuditTimelineComment } from "../graphql/operation-types";
import { useIntl } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  card: { minWidth: 0 },
  message: { margin: 0, whiteSpace: "pre-wrap", overflowWrap: "anywhere" },
  author: { color: token.colorTextSecondary, fontSize: token.fontSizeSM },
  timestamp: {
    color: token.colorTextSecondary,
    fontSize: token.fontSizeSM,
    fontVariantNumeric: "tabular-nums",
  },
}));

export function AuditCommentCard({ comment }: { comment: AuditTimelineComment }) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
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
      <Flex vertical gap={8}>
        <Typography.Paragraph className={styles.message}>{comment.message}</Typography.Paragraph>
        <Flex align="center" justify="space-between" gap={8}>
          <Flex align="center" gap={8}>
            <Avatar size={20} src={comment.author.user?.avatar?.url}>
              {label.slice(0, 1).toUpperCase()}
            </Avatar>
            <Typography.Text className={styles.author}>{label}</Typography.Text>
          </Flex>
          <Tooltip title={fullTimestamp}>
            <time className={styles.timestamp} dateTime={comment.createdAt}>
              {compactTimestamp}
            </time>
          </Tooltip>
        </Flex>
      </Flex>
    </article>
  );
}
