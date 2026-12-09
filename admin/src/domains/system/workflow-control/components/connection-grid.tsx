"use client";
import { useRef } from "react";
import { useIntl } from "react-intl";
import { AgGridReact } from "ag-grid-react";
import { AllCommunityModule, ModuleRegistry, type ColDef } from "ag-grid-community";
import type { DocumentNode } from "@apollo/client";
import { useAgGridTheme, usePageConfig } from "@/hooks";
import type { UsePageConfigOptions } from "@/hooks/use-page-config";
import {
  useRelayConnectionQuery,
  type RelayConnection,
} from "@/graphql/hooks/use-relay-connection-query";
import { FilterWidget } from "@/layouts/filters";
import { CursorPagination } from "@/ui-kit/cursor-pagination";
import { ErrorState } from "zaytra/admin";
import type { ApiDbosApplication } from "@/graphql/types";
import type { ApplicationData } from "../graphql/operation-types";
import { messages } from "../messages";
import { useStyles } from "./styles";

ModuleRegistry.registerModules([AllCommunityModule]);

interface ConnectionGridProps<T, W extends object, O extends string> {
  applicationId: string;
  name: string;
  query: DocumentNode;
  config: Omit<UsePageConfigOptions<T, W, O>, "gridRef" | "storageKey">;
  columns: ColDef<T>[];
  getConnection: (application: ApiDbosApplication) => RelayConnection<T>;
  getId: (row: T) => string;
  onOpen?: (row: T) => void;
}

export function ConnectionGrid<T, W extends object, O extends string>({
  applicationId,
  name,
  query,
  config,
  columns,
  getConnection,
  getId,
  onOpen,
}: ConnectionGridProps<T, W, O>) {
  const intl = useIntl();
  const { styles } = useStyles();
  const theme = useAgGridTheme();
  const gridRef = useRef<AgGridReact<T>>(null);
  const page = usePageConfig<T, W, O>({
    ...config,
    gridRef,
    storageKey: `workflow-control-${name}`,
    defaultPageSize: 20,
  });
  const variables = {
    id: applicationId,
    first: page.first,
    after: page.after,
    last: page.last,
    before: page.before,
    where: page.where,
    orderBy: page.orderBy,
  };
  const result = useRelayConnectionQuery<ApplicationData, typeof variables, T, RelayConnection<T>>({
    query,
    variables,
    skip: page.skipQuery,
    getConnection: (data) => {
      const application = data?.workflowControlQuery.application;
      return application ? getConnection(application) : null;
    },
  });
  return (
    <div className={styles.list}>
      <FilterWidget {...page.filterWidgetProps} />
      {result.error && (
        <ErrorState
          title={intl.formatMessage(messages.fetchError)}
          description={result.error.message}
          testId={`workflow-control-${name}-error`}
        />
      )}
      <div className={styles.grid} data-testid={`workflow-control-${name}-grid`}>
        <AgGridReact<T>
          ref={gridRef}
          theme={theme}
          rowData={result.nodes}
          columnDefs={columns}
          defaultColDef={{
            resizable: true,
            sortable: true,
            comparator: () => 0,
            minWidth: 140,
            flex: 1,
          }}
          getRowId={({ data }) => getId(data)}
          rowHeight={48}
          onSortChanged={page.onSortChanged}
          initialState={page.gridStateProps.initialState}
          onStateUpdated={page.gridStateProps.onStateUpdated}
          onRowClicked={(event) => event.data && onOpen?.(event.data)}
          onCellKeyDown={(event) => {
            if ((event.event as KeyboardEvent)?.key === "Enter" && event.data) {
              onOpen?.(event.data);
            }
          }}
        />
      </div>
      <CursorPagination
        name={`workflow-control-${name}`}
        total={result.totalCount}
        rangeStart={page.getRangeStart(result.nodes.length)}
        rangeEnd={Math.min(page.getRangeEnd(result.nodes.length), result.totalCount)}
        pageSize={page.pageSize}
        pageSizeOptions={page.pageSizeOptions}
        hasNext={result.pageInfo?.hasNextPage ?? false}
        hasPrev={result.pageInfo?.hasPreviousPage ?? false}
        onNext={() => result.pageInfo?.endCursor && page.goToNextPage(result.pageInfo.endCursor)}
        onPrev={() =>
          result.pageInfo?.startCursor && page.goToPrevPage(result.pageInfo.startCursor)
        }
        onPageSizeChange={page.setPageSize}
      />
    </div>
  );
}
