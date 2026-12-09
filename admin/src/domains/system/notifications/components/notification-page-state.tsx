"use client";

import { Skeleton } from "antd";
import { createStyles } from "antd-style";
import { FormattedMessage } from "react-intl";
import { ErrorState } from "zaytra/admin";

const useStyles = createStyles(({ token }) => ({
  skeleton: {
    padding: token.padding,
  },
}));

export function NotificationPageState({
  error,
  loading,
}: {
  error: { message: string } | null;
  loading: boolean;
}) {
  const { styles } = useStyles();

  if (error) {
    return (
      <ErrorState
        description={error.message}
        title={
          <FormattedMessage id="admin.system.notifications.notificationPageState.unableToLoadNotificationSettings" />
        }
        testId="notification-page-error"
      />
    );
  }

  if (loading) {
    return (
      <div className={styles.skeleton}>
        <Skeleton active paragraph={{ rows: 6 }} title />
      </div>
    );
  }

  return null;
}
