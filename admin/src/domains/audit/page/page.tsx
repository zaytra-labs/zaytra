"use client";

import { useMemo, useState } from "react";
import { DatePicker, Flex, Select, Typography } from "antd";
import { createStyles } from "antd-style";
import type { Dayjs } from "dayjs";
import { AuditAction, type ApiAuditEntryWhereInput } from "@/graphql/types";
import { DataLayout } from "@/layouts/data";
import { AuditTimeline } from "../components";
import { useIntl, FormattedMessage } from "react-intl";

const useStyles = createStyles(({ token }) => ({
  content: {
    width: "100%",
    maxWidth: 960,
    marginInline: "auto",
    paddingBottom: token.paddingXL,
  },
  toolbar: {
    width: "100%",
    flexWrap: "wrap",
  },
  actionFilter: {
    minWidth: 220,
    flex: "1 1 220px",
  },
  dateFilter: {
    flex: "0 1 320px",
  },
}));

type DateRange = [Dayjs | null, Dayjs | null] | null;

export default function AuditLogPage() {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const [actions, setActions] = useState<AuditAction[]>([]);
  const [dateRange, setDateRange] = useState<DateRange>(null);
  const where = useMemo<ApiAuditEntryWhereInput | null>(() => {
    const occurredFrom = dateRange?.[0]?.startOf("day").toISOString();
    const occurredTo = dateRange?.[1]?.endOf("day").toISOString();
    if (!actions.length && !occurredFrom && !occurredTo) {
      return null;
    }
    return {
      ...(actions.length ? { actions } : {}),
      ...(occurredFrom ? { occurredFrom } : {}),
      ...(occurredTo ? { occurredTo } : {}),
    };
  }, [actions, dateRange]);

  return (
    <DataLayout name="audit-log">
      <DataLayout.Header>
        <Flex vertical gap={2}>
          <DataLayout.Title>
            <FormattedMessage id="admin.system.page.auditLog" />
          </DataLayout.Title>
          <Typography.Text type="secondary">
            <FormattedMessage id="admin.system.page.aChronologicalRecordOfChangesMadeInThisS" />
          </Typography.Text>
        </Flex>
      </DataLayout.Header>
      <DataLayout.Toolbar>
        <Flex className={styles.toolbar} gap="small">
          <Select
            allowClear
            className={styles.actionFilter}
            data-testid="audit-log-action-filter"
            maxTagCount="responsive"
            mode="multiple"
            onChange={setActions}
            options={[
              {
                label: adminIntl.formatMessage({
                  id: "admin.system.page.created",
                }),
                value: AuditAction.Create,
              },
              {
                label: adminIntl.formatMessage({
                  id: "admin.system.page.updated",
                }),
                value: AuditAction.Update,
              },
              {
                label: adminIntl.formatMessage({
                  id: "admin.system.page.deleted",
                }),
                value: AuditAction.Delete,
              },
            ]}
            placeholder={adminIntl.formatMessage({
              id: "admin.system.page.allActions",
            })}
            value={actions}
          />
          <div className={styles.dateFilter} data-testid="audit-log-date-filter">
            <DatePicker.RangePicker
              allowClear
              style={{ width: "100%" }}
              onChange={(value) => setDateRange(value as DateRange)}
              value={dateRange}
            />
          </div>
        </Flex>
      </DataLayout.Toolbar>
      <DataLayout.Content className={styles.content}>
        <AuditTimeline
          title={adminIntl.formatMessage({
            id: "admin.system.page.projectActivity",
          })}
          where={where}
        />
      </DataLayout.Content>
    </DataLayout>
  );
}
