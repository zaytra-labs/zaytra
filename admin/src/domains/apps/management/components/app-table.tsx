"use client";

import type { ReactNode } from "react";
import { useIntl } from "react-intl";
import { Avatar, AvatarFallback, AvatarImage, DataTable, Text } from "zaytra/admin";
import type { ManagementAppListItem } from "../graphql/operation-types";
import { AppStatusTag } from "./app-status-tag";

const styles = {
  name: "flex min-w-0 items-center gap-2",
  avatar: "size-8 flex-none rounded-md",
  description: "line-clamp-2",
};

export interface AppTableProps {
  apps: readonly ManagementAppListItem[];
  loading?: boolean;
  /** Shown instead of rows when there are no Apps */
  empty: ReactNode;
  onOpen: (app: ManagementAppListItem) => void;
}

/** Apps of a project; a row opens the App. */
export function AppTable({ apps, loading, empty, onOpen }: AppTableProps) {
  const intl = useIntl();
  const label = (id: string) => intl.formatMessage({ id: `admin.apps.management.appTable.${id}` });

  return (
    <DataTable
      label={label("label")}
      rows={apps}
      rowKey={(app) => app.code}
      loading={loading}
      empty={empty}
      onRowClick={onOpen}
      columns={[
        {
          key: "app",
          label: label("app"),
          className: "w-[24%]",
          render: (app) => (
            <span className={styles.name}>
              <Avatar className={styles.avatar}>
                <AvatarImage src={app.icon.url} alt={app.icon.alt} />
                <AvatarFallback className={styles.avatar}>
                  {app.displayName.slice(0, 1).toUpperCase()}
                </AvatarFallback>
              </Avatar>
              <Text strong truncate>
                {app.displayName}
              </Text>
            </span>
          ),
        },
        {
          key: "description",
          label: label("description"),
          className: "whitespace-normal",
          render: (app) => <Text className={styles.description}>{app.description}</Text>,
        },
        {
          key: "status",
          label: label("status"),
          className: "w-[17%]",
          render: (app) => <AppStatusTag app={app} />,
        },
      ]}
    />
  );
}
