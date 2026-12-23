/**
 * @e2eScope Audit log
 * @e2e UI-alog — Show the project activity and the recorded details of an event
 * @e2e UI-aldt — Show who made a change and the values before and after
 * @e2e UI-alpg — Load older events on request and repeat a failed load
 * @e2e UI-alro — Refuse the audit log to a project viewer
 */
"use client";

import { useMemo, useState } from "react";
import dayjs from "dayjs";
import { AuditAction, type ApiAuditEntryWhereInput } from "@/graphql/types";
import { DataLayout } from "@/layouts/data";
import { HistoryFilters } from "../components/history-filters";
import { AuditTimeline } from "../components";
import { useIntl, FormattedMessage } from "react-intl";
import { DateRangePicker, Label, SelectField } from "zaytra/admin";
import { getDatePickerLocale } from "@/localization/date-locale";

const styles = {
  toolbar: "flex w-full flex-wrap items-end gap-2",
  field: "grid gap-2",
  actionFilter: "w-44",
  dateFilter: "w-60",
};

type DateRange = { from: Date; to: Date } | null;

export default function AuditLogPage() {
  const adminIntl = useIntl();
  const [filters, setFilters] = useState<ApiAuditEntryWhereInput>({});
  const [actions, setActions] = useState<AuditAction[]>([]);
  const [dateRange, setDateRange] = useState<DateRange>(null);
  const where = useMemo<ApiAuditEntryWhereInput | null>(() => {
    const historyFrom = dateRange ? dayjs(dateRange.from).startOf("day").toISOString() : undefined;
    const historyBefore = dateRange
      ? dayjs(dateRange.to).add(1, "day").startOf("day").toISOString()
      : undefined;
    if (!Object.keys(filters).length && !actions.length && !historyFrom && !historyBefore) {
      return null;
    }
    return {
      ...filters,
      ...(actions.length ? { actions } : {}),
      ...(historyFrom ? { historyFrom } : {}),
      ...(historyBefore ? { historyBefore } : {}),
    };
  }, [actions, dateRange, filters]);

  return (
    <DataLayout
      name="audit-log"
      fullWidth
      title={<FormattedMessage id="admin.system.page.auditLog" />}
      description={
        <FormattedMessage id="admin.system.page.aChronologicalRecordOfChangesMadeInThisS" />
      }
    >
      <DataLayout.Toolbar>
        <div className={styles.toolbar}>
          <HistoryFilters onChange={setFilters} />
          <div className={styles.field}>
            <Label htmlFor="audit-log-action">
              <FormattedMessage id="admin.system.page.action" />
            </Label>
            <SelectField
              id="audit-log-action"
              multiple
              allowClear
              className={styles.actionFilter}
              data-testid="audit-log-action-filter"
              maxTagCount="responsive"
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
          </div>
          <div className={styles.field}>
            <Label htmlFor="audit-log-date">
              <FormattedMessage id="admin.system.page.date" />
            </Label>
            <div className={styles.dateFilter} data-testid="audit-log-date-filter">
              <DateRangePicker
                id="audit-log-date"
                placeholder={<FormattedMessage id="admin.system.page.dateRange" />}
                allowClear
                locale={getDatePickerLocale(adminIntl.locale)}
                onChange={setDateRange}
                value={dateRange}
              />
            </div>
          </div>
        </div>
      </DataLayout.Toolbar>
      <AuditTimeline
        title={adminIntl.formatMessage({
          id: "admin.system.page.projectActivity",
        })}
        where={where}
      />
    </DataLayout>
  );
}
