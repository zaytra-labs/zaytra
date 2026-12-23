"use client";

import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from "react";
import { AgGridReact, type AgGridReactProps, type CustomCellRendererProps } from "ag-grid-react";
import type { ColDef, RowSelectionOptions } from "ag-grid-community";
import { LuEllipsis, LuTrash2 } from "react-icons/lu";
import { useIntl } from "react-intl";
import { useConfirm, Button, useToast, ActionMenu } from "zaytra/admin";
import { FloatingPanelStack } from "@/ui-kit/floating-panel-stack";

const ACTIONS_COLUMN = "entity-actions";
const SELECTION_COLUMN = "ag-Grid-SelectionColumn";

type RemoveResult = { userErrors: ReadonlyArray<{ message: string }> };

interface EntityDataGridProps<T> extends AgGridReactProps<T> {
  gridRef: RefObject<AgGridReact<T> | null>;
  onRemove: (row: T) => Promise<RemoveResult>;
  onRemoved: () => unknown | Promise<unknown>;
  actionsDisabled?: boolean;
  externalSelectionPanel?: boolean;
  /** Checkboxes are always visible, so the row menu has no "Select" item. */
  persistentCheckboxes?: boolean;
  disableCellInteractionOnSelection?: boolean;
  getEntityLabel?: (row: T) => string;
  getAdditionalActions?: (row: T) => Array<{ key: string; label: string; onClick: () => void }>;
}

/** Instance type exposed through `gridRef`; merged with the component's value export. */
export interface EntityDataGrid<T> extends AgGridReact<T> {}

/** Main table of deletable entities: selection via the menu and deletion with confirmation. */
export function EntityDataGrid<T>({
  gridRef,
  onRemove,
  onRemoved,
  actionsDisabled = false,
  externalSelectionPanel = false,
  persistentCheckboxes = false,
  disableCellInteractionOnSelection = false,
  getEntityLabel,
  getAdditionalActions,
  columnDefs,
  rowSelection: originalRowSelection,
  suppressCellFocus,
  suppressClickEdit,
  onSelectionChanged,
  onCellClicked,
  onRowClicked,
  ...props
}: EntityDataGridProps<T>) {
  const intl = useIntl();
  const toast = useToast();
  const confirm = useConfirm();
  const [selectionEnabled, setSelectionEnabled] = useState(false);
  const [selectedCount, setSelectedCount] = useState(0);
  const [removing, setRemoving] = useState(false);
  const disabled = actionsDisabled || removing;
  const latest = useRef({ disabled, onRemove, onRemoved });
  useEffect(() => {
    latest.current = { disabled, onRemove, onRemoved };
  }, [disabled, onRemove, onRemoved]);
  const removeLabel = intl.formatMessage({
    id: "admin.core.entityGrid.remove",
    defaultMessage: "Remove",
  });
  const clearSelection = useCallback(() => {
    gridRef.current?.api.deselectAll();
    setSelectionEnabled(false);
    setSelectedCount(0);
  }, [gridRef]);
  const confirmRemove = useCallback(
    (rows: T[]) => {
      if (latest.current.disabled || !rows.length) {
        return;
      }
      void confirm({
        kind: "destructive",
        title: intl.formatMessage(
          {
            id: "admin.core.entityGrid.confirmRemove",
            defaultMessage: "Remove {count, plural, one {item} other {# items}}?",
          },
          { count: rows.length },
        ),
        content: rows.length === 1 && getEntityLabel ? getEntityLabel(rows[0]) : undefined,
        okText: removeLabel,
        async onConfirm() {
          if (latest.current.disabled) {
            return;
          }
          latest.current.disabled = true;
          setRemoving(true);
          try {
            const results = await Promise.all(rows.map((row) => latest.current.onRemove(row)));
            const errors = results.flatMap((result) => result.userErrors);
            if (!errors.length) {
              clearSelection();
            }
            await latest.current.onRemoved();
            if (errors.length) {
              throw new Error(errors[0].message);
            }
          } catch (error) {
            toast.userErrors([{ message: error instanceof Error ? error.message : "" }]);
            throw error;
          } finally {
            setRemoving(false);
            latest.current.disabled = actionsDisabled;
          }
        },
      });
    },
    [actionsDisabled, clearSelection, confirm, getEntityLabel, intl, removeLabel, toast],
  );
  const rowSelection = useMemo<RowSelectionOptions<T>>(
    () => ({
      ...(typeof originalRowSelection === "object" ? originalRowSelection : {}),
      mode: "multiRow",
      checkboxes: persistentCheckboxes || selectionEnabled,
      headerCheckbox: persistentCheckboxes || selectionEnabled,
      enableClickSelection: false,
      // A running removal must not make rows unselectable: the grid would drop the selection, and
      // the rows that were not removed stay selected.
      isRowSelectable: (node) =>
        typeof originalRowSelection !== "object" ||
        !originalRowSelection.isRowSelectable ||
        originalRowSelection.isRowSelectable(node),
    }),
    [originalRowSelection, persistentCheckboxes, selectionEnabled],
  );
  const columns = useMemo(
    () => [
      ...(columnDefs ?? []).map((column, index, columns) =>
        index === columns.length - 1 ? { ...column, resizable: false } : column,
      ),
      {
        colId: ACTIONS_COLUMN,
        pinned: "right",
        lockPinned: true,
        headerName: "",
        width: 56,
        minWidth: 56,
        maxWidth: 56,
        sortable: false,
        filter: false,
        resizable: false,
        editable: false,
        suppressHeaderMenuButton: true,
        cellRenderer: ({ data, node }: CustomCellRendererProps<T>) =>
          data ? (
            <div
              onClick={(event) => event.stopPropagation()}
              onDoubleClick={(event) => event.stopPropagation()}
            >
              <ActionMenu
                items={[
                  ...(getAdditionalActions?.(data) ?? []),
                  ...(persistentCheckboxes
                    ? []
                    : [
                        {
                          key: "select",
                          label: intl.formatMessage({
                            id: "admin.core.entityGrid.select",
                            defaultMessage: "Select",
                          }),
                          onClick: () => {
                            if (latest.current.disabled) {
                              return;
                            }
                            if (disableCellInteractionOnSelection) {
                              gridRef.current?.api.stopEditing(true);
                              gridRef.current?.api.clearFocusedCell();
                            }
                            setSelectionEnabled(true);
                            node.setSelected(true);
                          },
                        },
                      ]),
                  {
                    key: "remove",
                    label: removeLabel,
                    icon: <LuTrash2 />,
                    danger: true,
                    onClick: () => confirmRemove([data]),
                  },
                ]}
                align="end"
                disabled={disabled}
              >
                <Button
                  variant="ghost"
                  size="icon-sm"
                  type="button"
                  disabled={disabled}
                  aria-label={intl.formatMessage({
                    id: "admin.core.entityGrid.actions",
                    defaultMessage: "Actions",
                  })}
                  data-testid={`entity-actions-${node.id}`}
                >
                  <LuEllipsis />
                </Button>
              </ActionMenu>
            </div>
          ) : null,
      } satisfies ColDef<T>,
    ],
    [
      columnDefs,
      confirmRemove,
      disableCellInteractionOnSelection,
      disabled,
      getAdditionalActions,
      gridRef,
      intl,
      persistentCheckboxes,
      removeLabel,
    ],
  );

  return (
    <>
      <AgGridReact<T>
        {...props}
        ref={gridRef}
        columnDefs={columns}
        rowSelection={rowSelection}
        suppressCellFocus={
          suppressCellFocus || (disableCellInteractionOnSelection && selectionEnabled)
        }
        suppressClickEdit={
          suppressClickEdit || (disableCellInteractionOnSelection && selectionEnabled)
        }
        onSelectionChanged={(event) => {
          const count = event.api.getSelectedRows().length;
          setSelectedCount(count);
          if (!count) {
            setSelectionEnabled(false);
          } else if (persistentCheckboxes) {
            // While rows are selected, a row click changes the selection instead of opening the row.
            setSelectionEnabled(true);
          }
          onSelectionChanged?.(event);
        }}
        onCellClicked={(event) => {
          if (event.column.getColId() === ACTIONS_COLUMN) {
            return;
          }
          if (event.column.getColId() === SELECTION_COLUMN) {
            return;
          }
          if (selectionEnabled) {
            return;
          }
          onCellClicked?.(event);
        }}
        onRowClicked={(event) => {
          const target = event.event?.target;
          if (
            target instanceof Element &&
            target.closest(`[col-id="${ACTIONS_COLUMN}"], [col-id="${SELECTION_COLUMN}"]`)
          ) {
            return;
          }
          if (selectionEnabled) {
            if (!disabled && event.node.selectable) {
              event.node.setSelected(!event.node.isSelected());
            }
            return;
          }
          onRowClicked?.(event);
        }}
      />
      {!externalSelectionPanel && (
        <FloatingPanelStack
          panels={
            selectedCount
              ? [
                  {
                    type: "selection",
                    count: selectedCount,
                    onDeselectAll: clearSelection,
                    actions: [
                      {
                        key: "remove",
                        label: removeLabel,
                        danger: true,
                        icon: <LuTrash2 />,
                        disabled,
                        loading: removing,
                        onClick: () => confirmRemove(gridRef.current?.api.getSelectedRows() ?? []),
                      },
                    ],
                  },
                ]
              : []
          }
        />
      )}
    </>
  );
}
