"use client";
import { useMemo, useState } from "react";
import { Button } from "antd";
import { useIntl } from "react-intl";
import type { ColDef, ICellRendererParams } from "ag-grid-community";
import { DbosExecutorState, type ApiDbosApplication, type ApiDbosExecutor } from "@/graphql/types";
import { EXECUTORS_QUERY } from "../graphql/queries";
import { executorFilters, executorSort, executorSearch } from "../page/page-config";
import { messages } from "../messages";
import { ConnectionGrid } from "./connection-grid";
import { CommandForm } from "./command-form";
import { StatusTag } from "./status-tag";

export function ExecutorList({ application }: { application: ApiDbosApplication }) {
  const intl = useIntl();
  const [target, setTarget] = useState<ApiDbosExecutor | null>(null);
  const columns = useMemo<ColDef<ApiDbosExecutor>[]>(
    () => [
      ...(["instance", "executorId", "applicationVersion", "runtime"] as const).map((field) => ({
        field,
        headerName: intl.formatMessage(messages[field]),
      })),
      {
        field: "state",
        headerName: intl.formatMessage(messages.state),
        cellRenderer: ({ value }: ICellRendererParams) => <StatusTag value={value} />,
      },
      {
        field: "lastHeartbeatAt",
        resizable: false,
        headerName: intl.formatMessage(messages.lastHeartbeatAt),
        minWidth: 180,
        valueFormatter: ({ value }) =>
          value ? intl.formatDate(value, { dateStyle: "short", timeStyle: "medium" }) : "—",
      },
      {
        colId: "action",
        pinned: "right",
        lockPinned: true,
        resizable: false,
        headerName: intl.formatMessage(messages.action),
        sortable: false,
        minWidth: 210,
        cellRenderer: ({ data }: ICellRendererParams<ApiDbosExecutor>) =>
          data?.state === DbosExecutorState.Dead && (
            <Button
              size="small"
              disabled={!application.controlAvailable}
              onClick={() => setTarget(data)}
            >
              {intl.formatMessage(messages.recover)}
            </Button>
          ),
      },
    ],
    [intl, application.controlAvailable],
  );
  return (
    <>
      {target && (
        <CommandForm
          key={target.id}
          kind="recover"
          targetId={target.id}
          applicationId={application.id}
          onClose={() => setTarget(null)}
        />
      )}
      <ConnectionGrid
        applicationId={application.id}
        name="executors"
        query={EXECUTORS_QUERY}
        config={{
          filterSchema: executorFilters,
          sortFieldMapping: executorSort,
          buildSearchCondition: executorSearch,
        }}
        columns={columns}
        getConnection={(app) => app.executors}
        getId={(row) => row.id}
      />
    </>
  );
}
