"use client";

import Link from "next/link";
import type { ReactNode } from "react";
import { LuUsers } from "react-icons/lu";
import { FormattedMessage, useIntl } from "react-intl";
import { NotificationAudience } from "@/graphql/types";
import { DataLayout } from "@/layouts/data";
import { useBreadcrumbs } from "@/layouts/shell";
import { usePathParams } from "@/registry";
import { cn } from "zaytra/admin";

const AUDIENCES = [
  {
    audience: NotificationAudience.User,
    path: "/:orgName/:projectName/system/notifications",
    label: "admin.system.notifications.page.userNotifications",
  },
  {
    audience: NotificationAudience.Staff,
    path: "/:orgName/:projectName/system/notifications/staff",
    label: "admin.system.notifications.page.staffNotifications",
  },
] as const;

const styles = {
  root: "flex flex-col gap-6 lg:flex-row lg:gap-4",
  nav: "flex flex-none flex-col gap-1 lg:w-48",
  navTitle: "flex items-center gap-2 text-sm font-semibold",
  navItem:
    "ml-3 rounded-md px-2.5 py-1.5 text-sm font-medium outline-none hover:bg-muted focus-visible:ring-[3px] focus-visible:ring-ring/50",
  content: "flex min-w-0 flex-1 flex-col gap-6",
};

/** Notification settings: the audiences on the left, the settings of the selected one on the right. */
export function NotificationsLayout({
  audience,
  children,
}: {
  audience: NotificationAudience;
  children: ReactNode;
}) {
  const intl = useIntl();
  const { resolvePath } = usePathParams();
  const current = AUDIENCES.find((item) => item.audience === audience);
  useBreadcrumbs([{ label: current && intl.formatMessage({ id: current.label }) }]);

  return (
    <DataLayout
      fullWidth
      name="notifications"
      title={<FormattedMessage id="admin.system.notifications.page.notifications" />}
    >
      <div className={styles.root}>
        <nav className={styles.nav} aria-labelledby="notifications-audience">
          <span id="notifications-audience" className={styles.navTitle}>
            <LuUsers aria-hidden />
            <FormattedMessage id="admin.system.notifications.page.audience" />
          </span>
          {AUDIENCES.map((item) => (
            <Link
              key={item.audience}
              href={resolvePath(item.path)}
              aria-current={item === current ? "page" : undefined}
              className={cn(styles.navItem, item === current && "bg-muted")}
            >
              <FormattedMessage id={item.label} />
            </Link>
          ))}
        </nav>
        <div className={styles.content}>{children}</div>
      </div>
    </DataLayout>
  );
}
