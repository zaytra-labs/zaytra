"use client";

import { useState, useCallback, useMemo, useRef, useEffect, type MutableRefObject } from "react";
import { AgGridReact } from "ag-grid-react";
import {
  ModuleRegistry,
  AllCommunityModule,
  RowSelectionModule,
  SelectionChangedEvent,
  RowDoubleClickedEvent,
} from "ag-grid-community";
import { useFilters, FilterWidget, buildFilterWhere } from "@/layouts/filters";
import { CursorPagination } from "@/ui-kit/cursor-pagination";
import { useAgGridTheme } from "@/hooks";
import { useFiles } from "@/domains/media/hooks";
import { filterSchema, mediaFilterTransformers } from "@/domains/media/page/filter-schema";
import { MediaPreview, useMediaPreview } from "@/domains/media/components/media-preview";
import {
  mediaPickerConfig,
  type IMediaPickerEntity,
} from "@/shared/components/entity-picker-modal/configs/media-picker-config";
import type { ApiFile, ApiFileWhereInput } from "@/graphql/types";
import { useIntl } from "react-intl";
import { useStyles } from "./upload-media-modal.styles";

ModuleRegistry.registerModules([AllCommunityModule, RowSelectionModule]);

function buildAcceptWhere(accept: string): ApiFileWhereInput | undefined {
  const acceptedTypes = accept
    .split(",")
    .map((value) => value.trim().toLocaleLowerCase())
    .filter(Boolean);

  if (acceptedTypes.length === 0 || acceptedTypes.includes("*/*")) {
    return undefined;
  }

  const conditions = acceptedTypes.map((acceptedType): ApiFileWhereInput => {
    if (acceptedType.endsWith("/*")) {
      return { mimeType: { _startsWithi: acceptedType.slice(0, -1) } };
    }
    if (acceptedType.startsWith(".")) {
      return { ext: { _eq: acceptedType.slice(1) } };
    }
    return { mimeType: { _eq: acceptedType } };
  });

  return conditions.length === 1 ? conditions[0] : { _or: conditions };
}

interface IMediaLibraryTabProps {
  accept: string;
  selectionMode: "single" | "multi";
  excludeIds: string[];
  selectedIds: string[];
  onSelectedIdsChange: (updater: (prev: string[]) => string[]) => void;
  /** Files from all visited pages: confirmation takes them from here rather than from the current page */
  filesCache: MutableRefObject<Map<string, ApiFile>>;
}

export function MediaLibraryTab({
  accept,
  selectionMode,
  excludeIds,
  selectedIds,
  onSelectedIdsChange,
  filesCache,
}: IMediaLibraryTabProps) {
  const adminIntl = useIntl();
  const { styles } = useStyles();
  const agGridTheme = useAgGridTheme();
  const gridRef = useRef<AgGridReact<IMediaPickerEntity>>(null);
  const [isGridReady, setIsGridReady] = useState(false);

  // Filter state
  const { filters, widgetProps } = useFilters({
    schema: filterSchema,
  });

  // Pagination state
  const [searchValue, setSearchValue] = useState("");
  const [pageSize, setPageSize] = useState(20);
  const [cursor, setCursor] = useState<string | null>(null);
  const [cursorStack, setCursorStack] = useState<string[]>([]);
  const localizedColumns = useMemo(
    () =>
      mediaPickerConfig.columns.map((column) => ({
        ...column,
        headerName:
          column.headerName && column.headerName.startsWith("admin.")
            ? adminIntl.formatMessage({ id: column.headerName })
            : column.headerName,
      })),
    [adminIntl],
  );
  const acceptWhere = useMemo(() => buildAcceptWhere(accept), [accept]);
  const { where, error: filterError } = useMemo(
    () =>
      buildFilterWhere<ApiFileWhereInput>(filters, {
        transformers: mediaFilterTransformers,
        searchCondition: searchValue.trim()
          ? { originalName: { _containsi: searchValue.trim() } }
          : undefined,
        conditions: acceptWhere ? [acceptWhere] : [],
      }),
    [filters, searchValue, acceptWhere],
  );

  // Data fetching
  const { files, totalCount, pageInfo, loading } = useFiles({
    first: pageSize,
    after: cursor,
    where,
    skip: Boolean(filterError),
  });

  // Media preview
  const mediaPreview = useMediaPreview(files);

  // Transform files to picker entities
  const transformedData = useMemo(() => {
    const transformed = files.map((file): IMediaPickerEntity => ({
      id: file.id,
      title: file.originalName || file.id,
      image: file.url,
      url: file.url,
      originalName: file.originalName ?? null,
      mimeType: file.mimeType ?? null,
      sizeBytes: Number(file.sizeBytes) || 0,
      ext: file.ext ?? null,
      createdAt: file.createdAt,
      provider: file.provider,
    }));

    // Filter out excluded IDs
    if (excludeIds.length > 0) {
      return transformed.filter((item) => !excludeIds.includes(item.id));
    }

    return transformed;
  }, [files, excludeIds]);

  // Pagination calculations
  const rangeStart = cursorStack.length * pageSize + 1;
  const rangeEnd = Math.min(rangeStart + files.length - 1, totalCount);

  const resetPagination = useCallback(() => {
    setCursor(null);
    setCursorStack([]);
  }, []);

  const handleNext = useCallback(() => {
    if (pageInfo?.hasNextPage && pageInfo.endCursor) {
      setCursorStack((prev) => [...prev, cursor || ""]);
      setCursor(pageInfo.endCursor);
    }
  }, [pageInfo, cursor]);

  const handlePrev = useCallback(() => {
    if (cursorStack.length > 0) {
      const newStack = [...cursorStack];
      const prevCursor = newStack.pop();
      setCursorStack(newStack);
      setCursor(prevCursor || null);
    }
  }, [cursorStack]);

  const handlePageSizeChange = useCallback(
    (size: number) => {
      setPageSize(size);
      resetPagination();
    },
    [resetPagination],
  );

  // Selection handling
  // The selection lives outside the grid: files selected on other pages are not lost when the page changes
  const handleSelectionChanged = useCallback(
    (event: SelectionChangedEvent<IMediaPickerEntity>) => {
      const pageIds = new Set(transformedData.map((row) => row.id));
      const ids = event.api.getSelectedRows().map((row) => mediaPickerConfig.getRowId(row));
      onSelectedIdsChange((prev) => {
        const kept = prev.filter((id) => !pageIds.has(id));
        return selectionMode === "single" ? ids.slice(-1) : [...kept, ...ids];
      });
    },
    [onSelectedIdsChange, selectionMode, transformedData],
  );

  // Restore the selection in the grid when it is ready and when the page changes
  useEffect(() => {
    const api = gridRef.current?.api;
    if (!isGridReady || !api) {
      return;
    }
    api.forEachNode((node) => {
      if (node.data) {
        node.setSelected(selectedIds.includes(mediaPickerConfig.getRowId(node.data)));
      }
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isGridReady, transformedData]);

  useEffect(() => {
    files.forEach((file) => filesCache.current.set(file.id, file));
  }, [files, filesCache]);

  const handleGridReady = useCallback(() => {
    setIsGridReady(true);
  }, []);

  // Double-click to open preview
  const handleRowDoubleClicked = useCallback(
    (event: RowDoubleClickedEvent<IMediaPickerEntity>) => {
      if (event.data) {
        mediaPreview.openById(event.data.id);
      }
    },
    [mediaPreview],
  );

  return (
    <div className={styles.library} data-testid="upload-media-library">
      {/* Toolbar with filters */}
      <div className={styles.libraryToolbar}>
        <FilterWidget
          {...widgetProps}
          logicalOperators
          error={filterError?.message}
          onChange={(value) => {
            widgetProps.onChange(value);
            resetPagination();
          }}
          searchProps={{
            searchValue,
            onChangeSearchValue: (value) => {
              setSearchValue(value);
              resetPagination();
            },
          }}
        />
      </div>

      {/* AG Grid */}
      <div className={styles.libraryGrid}>
        <AgGridReact<IMediaPickerEntity>
          ref={gridRef}
          theme={agGridTheme}
          rowData={transformedData}
          columnDefs={localizedColumns}
          getRowId={(params) => mediaPickerConfig.getRowId(params.data)}
          rowHeight={52}
          headerHeight={40}
          rowSelection={{
            mode: selectionMode === "single" ? "singleRow" : "multiRow",
            checkboxes: true,
            headerCheckbox: selectionMode === "multi",
            enableClickSelection: true,
            enableSelectionWithoutKeys: true,
          }}
          selectionColumnDef={{
            cellStyle: { display: "flex", alignItems: "center" },
          }}
          suppressCellFocus
          suppressMovableColumns
          onSelectionChanged={handleSelectionChanged}
          onGridReady={handleGridReady}
          onRowDoubleClicked={handleRowDoubleClicked}
          rowStyle={{ cursor: "pointer" }}
          loading={loading}
          defaultColDef={{
            resizable: false,
            sortable: false,
            cellStyle: { display: "flex", alignItems: "center" },
          }}
        />
      </div>

      {/* Pagination */}
      {/* The column gap and tab padding provide the spacing: the pagination's own padding would double it */}
      <CursorPagination
        style={{ padding: 0 }}
        total={totalCount}
        rangeStart={totalCount > 0 ? rangeStart : 0}
        rangeEnd={rangeEnd}
        pageSize={pageSize}
        hasNext={pageInfo?.hasNextPage ?? false}
        hasPrev={cursorStack.length > 0}
        onNext={handleNext}
        onPrev={handlePrev}
        onPageSizeChange={handlePageSizeChange}
      />

      <MediaPreview
        items={files}
        visible={mediaPreview.visible}
        currentIndex={mediaPreview.currentIndex}
        onClose={mediaPreview.close}
        onIndexChange={mediaPreview.setCurrentIndex}
      />
    </div>
  );
}
