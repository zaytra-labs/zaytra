"use client";

import { useRef } from "react";
import { EntityDataGrid } from "@/shared/components/entity-data-grid/entity-data-grid";
import { AgGridReact } from "ag-grid-react";
import { AllCommunityModule, ModuleRegistry } from "ag-grid-community";
import { useAgGridTheme } from "@/hooks";
import type { AdminDataGridProps } from "zaytra/admin";

ModuleRegistry.registerModules([AllCommunityModule]);

export function ExtensionDataGrid<TRowData>({
  height = 420,
  rowData,
  columnDefs,
  gridRef,
  onRemove,
  onRemoved,
  actionsDisabled,
  getEntityLabel,
  ...props
}: AdminDataGridProps<TRowData>) {
  const theme = useAgGridTheme();

  const internalRef = useRef<AgGridReact<TRowData>>(null);

  return (
    <div style={{ height, minHeight: 0 }}>
      {onRemove && onRemoved ? (
        <EntityDataGrid<TRowData>
          {...props}
          gridRef={gridRef ?? internalRef}
          onRemove={onRemove}
          onRemoved={onRemoved}
          actionsDisabled={actionsDisabled}
          getEntityLabel={getEntityLabel}
          theme={theme}
          rowData={[...rowData]}
          columnDefs={[...columnDefs]}
        />
      ) : (
        <AgGridReact<TRowData>
          ref={gridRef ?? internalRef}
          {...props}
          theme={theme}
          rowData={[...rowData]}
          columnDefs={[...columnDefs]}
        />
      )}
    </div>
  );
}
