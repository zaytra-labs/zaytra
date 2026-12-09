"use client";
import { Flex, Typography } from "antd";
import { useIntl } from "react-intl";
import { ErrorState } from "zaytra/admin";
import { AgGridReact } from "ag-grid-react";
import type { ColDef } from "ag-grid-community";
import { useAgGridTheme } from "@/hooks";
import type { ApiDbosQueue, ApiDbosSchedule } from "@/graphql/types";
import { useApplicationQuery } from "../hooks/use-application-query";
import { QUEUES_QUERY, SCHEDULES_QUERY } from "../graphql/queries";
import { messages } from "../messages";
import { useStyles } from "./styles";

export function QueueList({ applicationId }: { applicationId: string }) {
  const intl = useIntl();
  const theme = useAgGridTheme();
  const { styles } = useStyles();
  const queues = useApplicationQuery(QUEUES_QUERY, applicationId);
  const schedules = useApplicationQuery(SCHEDULES_QUERY, applicationId);
  const columns: ColDef<ApiDbosQueue>[] = [
    ...(
      [
        "name",
        "concurrency",
        "workerConcurrency",
        "partitionConcurrency",
        "partitionWorkerConcurrency",
      ] as const
    ).map((field) => ({
      field,
      headerName: intl.formatMessage(messages[field]),
    })),
    {
      headerName: intl.formatMessage(messages.rateLimit),
      valueGetter: ({ data }) =>
        data?.rateLimit
          ? `${data.rateLimit.limitPerPeriod} / ${data.rateLimit.periodSeconds}s`
          : "—",
    },
    {
      headerName: intl.formatMessage(messages.partitionRateLimit),
      valueGetter: ({ data }) =>
        data?.partitionRateLimit
          ? `${data.partitionRateLimit.limitPerPeriod} / ${data.partitionRateLimit.periodSeconds}s`
          : "—",
    },
  ];
  const scheduleColumns: ColDef<ApiDbosSchedule>[] = (
    ["name", "workflowName", "cronExpression", "timezone", "status", "queueName"] as const
  ).map((field) => ({
    field,
    headerName: intl.formatMessage(messages[field === "status" ? "status" : field]),
  }));
  return (
    <Flex vertical gap="middle">
      {queues.error && (
        <ErrorState description={queues.error.message} testId="workflow-queues-error" />
      )}
      <div className={styles.table}>
        <AgGridReact<ApiDbosQueue>
          theme={theme}
          rowData={queues.application?.queues ?? []}
          columnDefs={columns}
          defaultColDef={{ flex: 1, minWidth: 150, resizable: true, sortable: true }}
          getRowId={({ data }) => data.name}
        />
      </div>
      <Typography.Title level={5}>{intl.formatMessage(messages.schedules)}</Typography.Title>
      {schedules.error && (
        <ErrorState description={schedules.error.message} testId="workflow-schedules-error" />
      )}
      <div className={styles.table}>
        <AgGridReact<ApiDbosSchedule>
          theme={theme}
          rowData={schedules.application?.schedules ?? []}
          columnDefs={scheduleColumns}
          defaultColDef={{ flex: 1, minWidth: 150, resizable: true, sortable: true }}
          getRowId={({ data }) => data.id}
        />
      </div>
    </Flex>
  );
}
