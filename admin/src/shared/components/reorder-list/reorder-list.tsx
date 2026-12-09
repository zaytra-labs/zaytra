"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { LoadingOutlined } from "@ant-design/icons";
import { Spin, theme } from "antd";
import { createStyles } from "antd-style";
import {
  AllCommunityModule,
  ModuleRegistry,
  type BodyScrollEndEvent,
  type ColDef,
  type GetRowIdParams,
  type RowDragEndEvent,
  type RowDragEnterEvent,
} from "ag-grid-community";
import { AgGridReact } from "ag-grid-react";
import { useIntl } from "react-intl";
import { useAgGridTheme } from "@/shared/hooks/use-ag-grid-theme";
import { GridModalBody } from "@/shared/components/grid-modal-body";
import { useToast } from "zaytra/admin";

ModuleRegistry.registerModules([AllCommunityModule]);

/** How many rows before the end of the list the next page is loaded */
const LOAD_MORE_THRESHOLD = 8;

const useStyles = createStyles(() => ({
  dragDisabled: {
    height: "100%",
    "& .ag-row-drag": {
      pointerEvents: "none",
      cursor: "not-allowed",
      opacity: 0.45,
    },
    "& .ag-row-drag.ag-invisible": { display: "none" },
  },
  grid: { height: "100%" },
}));

/** List item: only a stable `id` is required */
export interface IReorderItem {
  id: string;
}

/** Moving a single item: the server receives the neighbor next to which it was placed */
export interface IReorderMove {
  itemId: string;
  /** Placed before this item (moving up) */
  beforeId?: string;
  /** Placed after this item (moving down) */
  afterId?: string;
  fromIndex: number;
  toIndex: number;
}

/** Result of saving a move; business errors are returned, transport errors may be thrown */
export interface IReorderResult {
  errors: ReadonlyArray<{ message: string }>;
}

export interface IReorderListProps<TItem extends IReorderItem> {
  /** Items from the server in the current order; when more pages load, new items are appended to the end */
  items: readonly TItem[];
  /** Data columns; the list adds the drag column and the save indicator */
  columns: ColDef<TItem>[];
  /**
   * Saves the move. Must return the mutation promise: until it settles, the list
   * is locked. An error in `errors` or an exception reverts the order and shows a toast.
   */
  onReorder: (move: IReorderMove) => Promise<IReorderResult | void>;
  /** Called after a successful save (to refresh the parent) */
  onReordered?: () => unknown | Promise<unknown>;
  /** intl key of the success toast */
  successMessage?: string;
  /** The first load is in progress */
  loading?: boolean;
  hasMore?: boolean;
  /** Loads the next page when scrolling reaches the end */
  onLoadMore?: () => void | Promise<unknown>;
  rowHeight?: number;
  testId?: string;
}

/**
 * List with drag-and-drop and optimistic saving: the order changes immediately and on error
 * is reverted with a toast. Built on AG Grid `rowDrag` for large lists and loading more
 * pages; placed in `ModalFrame size="full" bleed`.
 */
export function ReorderList<TItem extends IReorderItem>({
  items,
  columns,
  onReorder,
  onReordered,
  successMessage = "admin.core.reorderList.saved",
  loading = false,
  hasMore = false,
  onLoadMore,
  rowHeight = 56,
  testId,
}: IReorderListProps<TItem>) {
  const intl = useIntl();
  const toast = useToast();
  const { token } = theme.useToken();
  const { styles, cx } = useStyles();
  const agGridTheme = useAgGridTheme();
  const [rows, setRows] = useState<TItem[]>([]);
  const [savingId, setSavingId] = useState<string | null>(null);
  const saving = savingId !== null;
  const dragStartIndexRef = useRef<number | null>(null);

  // The local order takes priority over the server one while work is in progress: known items stay in place,
  // new ones (from loaded pages) are appended to the end, and vanished ones are removed.
  useEffect(() => {
    setRows((current) => {
      const byId = new Map(items.map((item) => [item.id, item]));
      const kept = current.flatMap((row) => {
        const fresh = byId.get(row.id);
        return fresh ? [fresh] : [];
      });
      const known = new Set(kept.map(({ id }) => id));
      return [...kept, ...items.filter(({ id }) => !known.has(id))];
    });
  }, [items]);

  const handleBodyScrollEnd = useCallback(
    (event: BodyScrollEndEvent<TItem>) => {
      if (
        hasMore &&
        event.direction === "vertical" &&
        event.api.getLastDisplayedRowIndex() >= rows.length - LOAD_MORE_THRESHOLD
      ) {
        void onLoadMore?.();
      }
    },
    [hasMore, onLoadMore, rows.length],
  );

  const handleRowDragEnter = useCallback(
    (event: RowDragEnterEvent<TItem>) => {
      const itemId = event.node.data?.id;
      dragStartIndexRef.current = itemId ? rows.findIndex(({ id }) => id === itemId) : null;
    },
    [rows],
  );

  const handleRowDragEnd = useCallback(
    (event: RowDragEndEvent<TItem>) => {
      const item = event.node.data;
      const oldIndex = dragStartIndexRef.current;
      dragStartIndexRef.current = null;
      if (!item || oldIndex == null || saving) {
        return;
      }

      const reordered: TItem[] = [];
      event.api.forEachNodeAfterFilterAndSort((node) => {
        if (node.data) {
          reordered.push(node.data);
        }
      });
      const newIndex = reordered.findIndex(({ id }) => id === item.id);
      if (newIndex < 0 || newIndex === oldIndex) {
        return;
      }

      const previousRows = rows;
      const movedDown = newIndex > oldIndex;
      const anchor = movedDown ? reordered[newIndex - 1] : reordered[newIndex + 1];
      if (!anchor) {
        event.api.setGridOption("rowData", previousRows);
        return;
      }

      const rollback = (errors: ReadonlyArray<{ message: string }>) => {
        setRows(previousRows);
        event.api.setGridOption("rowData", previousRows);
        toast.userErrors(errors);
      };

      setRows(reordered);
      setSavingId(item.id);
      void (async () => {
        try {
          const result = await onReorder({
            itemId: item.id,
            fromIndex: oldIndex,
            toIndex: newIndex,
            ...(movedDown ? { afterId: anchor.id } : { beforeId: anchor.id }),
          });
          if (result && result.errors.length > 0) {
            rollback(result.errors);
            return;
          }
        } catch (cause) {
          rollback([{ message: cause instanceof Error ? cause.message : "" }]);
          return;
        } finally {
          setSavingId(null);
        }
        toast.success(successMessage);
        await onReordered?.();
      })();
    },
    [onReorder, onReordered, rows, saving, successMessage, toast],
  );

  const columnDefs = useMemo<ColDef<TItem>[]>(
    () => [
      {
        headerName: "",
        width: 48,
        minWidth: 48,
        maxWidth: 48,
        rowDrag: ({ data }) => data?.id !== savingId,
        sortable: false,
        resizable: false,
        cellRenderer: ({ data }: { data?: TItem }) =>
          data?.id === savingId ? (
            <Spin
              aria-label={intl.formatMessage({ id: "admin.core.reorderList.saving" })}
              indicator={<LoadingOutlined spin style={{ color: token.colorTextDisabled }} />}
              size="small"
            />
          ) : null,
      },
      ...columns,
    ],
    [columns, intl, savingId, token.colorTextDisabled],
  );

  return (
    <GridModalBody>
      <div className={cx(styles.grid, saving && styles.dragDisabled)} data-testid={testId}>
        <AgGridReact<TItem>
          theme={agGridTheme}
          rowData={rows}
          columnDefs={columnDefs}
          getRowId={(params: GetRowIdParams<TItem>) => params.data.id}
          rowHeight={rowHeight}
          headerHeight={40}
          rowDragManaged
          animateRows
          suppressMovableColumns
          suppressCellFocus
          loading={loading && rows.length === 0}
          defaultColDef={{
            sortable: false,
            resizable: false,
            cellStyle: { display: "flex", alignItems: "center" },
          }}
          onBodyScrollEnd={handleBodyScrollEnd}
          onRowDragEnter={handleRowDragEnter}
          onRowDragEnd={handleRowDragEnd}
        />
      </div>
    </GridModalBody>
  );
}
