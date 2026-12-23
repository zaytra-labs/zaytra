"use client";

import React, { useCallback, useMemo, useRef } from "react";
import { AgGridReact } from "ag-grid-react";
import type {
  CellEditRequestEvent,
  CellDoubleClickedEvent,
  ColDef,
  GetRowIdParams,
  RowClassParams,
  RowDragEnterEvent,
  RowDragEndEvent,
} from "ag-grid-community";
import {
  CellSelectionProvider,
  ICellSelectionConfig,
  useCellSelectionContext,
} from "@/shared/components/ag-grid-cell-selection";
import type { IEditorGridProps, IEditorRowBase } from "./types";
import { useAgGridTheme } from "@/hooks";

// ============================================================================
// Styles
// ============================================================================

const styles = {
  gridWrapper:
    "h-full w-full [--ag-borders:solid_1px] [--ag-border-color:var(--input)] [--ag-row-border-color:var(--input)] [--ag-header-column-separator-display:block] [--ag-header-column-separator-color:var(--input)] [--ag-header-column-separator-width:1px] [&_.ag-root-wrapper]:rounded-md [&_.ag-header]:bg-muted/60 [&_.ag-row-hover]:bg-accent [&_.ag-cell]:flex [&_.ag-cell]:items-center [&_.ag-cell]:text-[13px] [&_.ag-cell]:border-r [&_.ag-cell]:border-r-input [&_.ag-cell:has([data-selectable])]:cursor-default [&_.ag-cell:has([data-selectable])]:select-none [&_[data-selectable]]:w-full [&_[data-selectable]]:h-full [&_[data-selectable]]:flex [&_[data-selectable]]:items-center [&_.ag-cell:has([data-selected='true'])]:bg-ag-range-selection-background-color [&_.ag-header-cell]:text-[13px] [&_.ag-header-cell]:font-medium [&_.ag-header-cell]:text-muted-foreground [&_.ag-header-cell]:border-r [&_.ag-header-cell]:border-r-input [&_.ag-header-cell-resize]:opacity-0 [&_.ag-header-cell-resize]:transition-opacity [&_.ag-header-cell-resize]:duration-200 [&_.ag-header-cell-resize]:h-full [&_.ag-header-cell-resize]:top-0 [&_.ag-header-cell-resize]:hover:opacity-100 [&_.ag-pinned-left-cols-container]:bg-card [&_.ag-pinned-right-cols-container]:bg-card [&_.ec-cell]:flex [&_.ec-cell]:items-center [&_.ec-cell]:w-full [&_.ec-cell]:h-full [&_.ec-cell--right]:justify-end [&_.ec-cell--right]:pr-1 [&_[data-selectable].ec-cell--right]:justify-end [&_[data-selectable].ec-cell--right]:pr-1 [&_.ec-cell--center]:justify-center [&_[data-selectable].ec-cell--center]:justify-center [&_.ec-diff]:flex [&_.ec-diff]:items-center [&_.ec-diff]:gap-1 [&_.ec-diff]:italic [&_.ec-diff\\_\\_old]:text-muted-foreground [&_.ec-diff\\_\\_old]:line-through [&_.ec-diff\\_\\_arrow]:text-muted-foreground [&_.ec-diff\\_\\_arrow]:text-xs [&_.ec-diff\\_\\_new]:font-semibold [&_.ec-diff\\_\\_new--negative]:font-semibold [&_.ec-diff\\_\\_new--negative]:text-destructive [&_.ec-value--zero]:text-destructive [&_.ec-value--secondary]:text-muted-foreground [&_.ec-title]:flex [&_.ec-title]:items-center [&_.ec-title]:gap-2 [&_.ec-title]:h-full [&_.ec-title]:w-full [&_.ec-title\\_\\_text]:overflow-hidden [&_.ec-title\\_\\_text]:text-ellipsis [&_.ec-title\\_\\_text]:whitespace-nowrap [&_.ec-title\\_\\_error]:text-destructive [&_.ec-title\\_\\_error]:text-xs [&_.ec-title\\_\\_error]:overflow-hidden [&_.ec-title\\_\\_error]:text-ellipsis [&_.ec-title\\_\\_error]:whitespace-nowrap [&_.ec-image]:w-10 [&_.ec-image]:h-10 [&_.ec-image]:rounded-sm [&_.ec-image]:object-cover [&_.ec-image--placeholder]:w-10 [&_.ec-image--placeholder]:h-10 [&_.ec-image--placeholder]:rounded-sm [&_.ec-image--placeholder]:bg-muted [&_.ec-image--placeholder]:shrink-0 [&_.ec-media-cell]:w-full [&_.ec-media-cell]:h-full [&_.ec-media-cell]:flex [&_.ec-media-cell]:items-center [&_.ec-media-cell]:justify-start [&_.ec-media-cell]:gap-2 [&_.ec-media-cell]:min-w-0 [&_.ec-option]:text-muted-foreground",
};

// ============================================================================
// Inner Grid Component (has access to cell selection context)
// ============================================================================

interface EditorGridInnerProps<T extends IEditorRowBase> {
  gridRef: React.RefObject<AgGridReact<T> | null>;
  rows: T[];
  displayRows: T[];
  columns: ColDef<T>[];
  rowHeight: number;
  headerHeight: number;
  getRowClass?: (data: T) => string;
  onSetFieldValue: (
    rowId: string,
    field: string,
    originalValue: unknown,
    newValue: unknown,
  ) => void;
  // Row drag-drop
  rowDragManaged?: boolean;
  onRowDragEnter?: (event: RowDragEnterEvent<T>) => void;
  onRowDragEnd?: (event: RowDragEndEvent<T>) => void;
  // Layout
  domLayout?: "normal" | "autoHeight" | "print";
  dataTestId?: string;
  onCellDoubleClicked?: (event: CellDoubleClickedEvent<T>) => void;
}

function EditorGridInnerComponent<T extends IEditorRowBase>({
  gridRef,
  rows,
  displayRows,
  columns,
  rowHeight,
  headerHeight,
  getRowClass: getRowClassProp,
  onSetFieldValue,
  rowDragManaged,
  onRowDragEnter,
  onRowDragEnd,
  domLayout,
  dataTestId,
  onCellDoubleClicked,
}: EditorGridInnerProps<T>) {
  const agGridTheme = useAgGridTheme();
  const { api: selectionApi } = useCellSelectionContext();

  // Get row ID
  const getRowId = useCallback((params: GetRowIdParams<T>) => {
    return params.data.id;
  }, []);

  // Get row class
  const getRowClass = useCallback(
    (params: RowClassParams<T>) => {
      if (!params.data || !getRowClassProp) {
        return "";
      }
      return getRowClassProp(params.data);
    },
    [getRowClassProp],
  );

  // Handle cell edit request - update all selected cells
  const handleCellEditRequest = useCallback(
    (event: CellEditRequestEvent<T>) => {
      const { data, colDef, newValue } = event;
      if (!data || !colDef?.field) {
        return;
      }

      const field = colDef.field;
      const selectedCells = selectionApi.selectedCells;

      // If we have selected cells in the same column, update all of them
      if (selectedCells.length > 0 && selectedCells[0].field === field) {
        selectedCells.forEach((cell) => {
          const originalRow = rows.find((r) => r.id === cell.rowId);
          if (originalRow) {
            const originalValue = (originalRow as Record<string, unknown>)[field];
            onSetFieldValue(cell.rowId, field, originalValue, newValue);
          }
        });
      } else {
        // No selection or different column - update single cell
        const originalRow = rows.find((r) => r.id === data.id);
        if (!originalRow) {
          return;
        }

        const originalValue = (originalRow as Record<string, unknown>)[field];
        onSetFieldValue(data.id, field, originalValue, newValue);
      }
    },
    [rows, onSetFieldValue, selectionApi],
  );

  return (
    <div className={styles.gridWrapper} data-testid={dataTestId}>
      <AgGridReact<T>
        ref={gridRef}
        theme={agGridTheme}
        rowData={displayRows}
        columnDefs={columns}
        rowHeight={rowHeight}
        headerHeight={headerHeight}
        groupHeaderHeight={0}
        getRowId={getRowId}
        getRowClass={getRowClass}
        readOnlyEdit
        stopEditingWhenCellsLoseFocus
        onCellEditRequest={handleCellEditRequest}
        onCellDoubleClicked={onCellDoubleClicked}
        suppressHeaderFocus
        suppressRowHoverHighlight
        animateRows={rowDragManaged ? true : false}
        suppressColumnVirtualisation
        suppressMovableColumns
        rowDragManaged={rowDragManaged}
        onRowDragEnter={onRowDragEnter}
        onRowDragEnd={onRowDragEnd}
        domLayout={domLayout}
        defaultColDef={{
          resizable: true,
          sortable: false,
          suppressMovable: true,
        }}
      />
    </div>
  );
}

// ============================================================================
// Main EditorGrid Component
// ============================================================================

export function EditorGrid<T extends IEditorRowBase>({
  getClipboardValue,
  parseClipboardValue,
  clipboardStringFields,
  rows,
  displayRows,
  columns,
  selectableColumns,
  rowHeight = 52,
  headerHeight = 44,
  getRowClass,
  onSetFieldValue,
  onSelectionEnter,
  onCellDoubleClicked,
  rowDragManaged,
  onRowDragEnter,
  onRowDragEnd,
  domLayout,
  dataTestId,
}: IEditorGridProps<T>) {
  const gridRef = useRef<AgGridReact<T>>(null);

  // Cell selection configuration
  const selectionConfig = useMemo(
    (): ICellSelectionConfig => ({
      singleColumnOnly: true,
      selectableColumns,
      clipboardStringFields,
      enableKeyboardShortcuts: true,
      getCellValue: (rowId, field) => {
        const row = displayRows.find((r) => r.id === rowId);
        return row
          ? getClipboardValue
            ? getClipboardValue(row, field)
            : (row as Record<string, unknown>)[field]
          : undefined;
      },
      setCellValue: (rowId, field, value) => {
        const originalRow = rows.find((r) => r.id === rowId);
        if (originalRow) {
          const originalValue = (originalRow as Record<string, unknown>)[field];
          const parsed = parseClipboardValue ? parseClipboardValue(field, value) : value;
          if (parsed !== undefined) {
            onSetFieldValue(rowId, field, originalValue, parsed);
          }
        }
      },
      incrementCellValue: (rowId, field, delta) => {
        const row = displayRows.find((r) => r.id === rowId);
        const originalRow = rows.find((r) => r.id === rowId);
        if (row && originalRow) {
          const currentValue = (row as Record<string, unknown>)[field];
          if (typeof currentValue === "number") {
            const originalValue = (originalRow as Record<string, unknown>)[field];
            onSetFieldValue(rowId, field, originalValue, currentValue + delta);
          }
        }
      },
      onSelectionEnter,
    }),
    [
      displayRows,
      rows,
      selectableColumns,
      onSetFieldValue,
      onSelectionEnter,
      getClipboardValue,
      parseClipboardValue,
      clipboardStringFields,
    ],
  );

  return (
    <CellSelectionProvider gridRef={gridRef} config={selectionConfig}>
      <EditorGridInnerComponent<T>
        gridRef={gridRef}
        rows={rows}
        displayRows={displayRows}
        columns={columns}
        rowHeight={rowHeight}
        headerHeight={headerHeight}
        getRowClass={getRowClass}
        onSetFieldValue={onSetFieldValue}
        rowDragManaged={rowDragManaged}
        onRowDragEnter={onRowDragEnter}
        onRowDragEnd={onRowDragEnd}
        domLayout={domLayout}
        dataTestId={dataTestId}
        onCellDoubleClicked={onCellDoubleClicked}
      />
    </CellSelectionProvider>
  );
}
