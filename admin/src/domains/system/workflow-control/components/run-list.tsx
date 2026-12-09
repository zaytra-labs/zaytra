"use client";
import { useMemo } from "react";
import { Button } from "antd";
import { useIntl } from "react-intl";
import type { ColDef, ICellRendererParams } from "ag-grid-community";
import type { ApiDbosWorkflow } from "@/graphql/types";
import { WORKFLOWS_QUERY } from "../graphql/queries";
import { workflowFilters, workflowSort, workflowSearch } from "../page/page-config";
import { useWorkflowModal } from "../modals";
import { messages } from "../messages";
import { ConnectionGrid } from "./connection-grid";
import { StatusTag } from "./status-tag";

export function RunList({ applicationId }: { applicationId: string }) {
  const intl = useIntl();
  const { push } = useWorkflowModal();
  const columns = useMemo<ColDef<ApiDbosWorkflow>[]>(
    () => [
      {
        field: "workflowName",
        headerName: intl.formatMessage(messages.workflowName),
        minWidth: 220,
        cellRenderer: ({ data }: ICellRendererParams<ApiDbosWorkflow>) =>
          data && (
            <Button
              type="link"
              onClick={(event) => {
                event.stopPropagation();
                push({ workflowId: data.id });
              }}
            >
              {data.workflowName}
            </Button>
          ),
      },
      { field: "workflowId", headerName: intl.formatMessage(messages.workflowId), minWidth: 230 },
      {
        field: "status",
        headerName: intl.formatMessage(messages.status),
        cellRenderer: ({ value }: ICellRendererParams) => <StatusTag value={value} />,
      },
      ...(["service", "queueName", "applicationVersion", "recoveryAttempts"] as const).map(
        (field) => ({ field, headerName: intl.formatMessage(messages[field]) }),
      ),
      ...(["createdAt", "completedAt"] as const).map((field) => ({
        field,
        headerName: intl.formatMessage(messages[field]),
        minWidth: 180,
        valueFormatter: ({ value }: { value: string }) =>
          value ? intl.formatDate(value, { dateStyle: "short", timeStyle: "medium" }) : "—",
      })),
    ],
    [intl, push],
  );
  return (
    <ConnectionGrid
      applicationId={applicationId}
      name="runs"
      query={WORKFLOWS_QUERY}
      config={{
        filterSchema: workflowFilters,
        sortFieldMapping: workflowSort,
        buildSearchCondition: workflowSearch,
        defaultSort: [{ colId: "createdAt", sort: "desc" }],
      }}
      columns={columns}
      getConnection={(application) => application.workflows}
      getId={(row) => row.id}
      onOpen={(row) => push({ workflowId: row.id })}
    />
  );
}
