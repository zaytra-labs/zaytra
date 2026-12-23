/**
 * @e2eScope Files
 * @e2e UI-file — List the project files and remove one or several of them
 * @e2e UI-fltr — Filter the files and clear the filter
 * @e2e UI-fprv — Preview a file and move to the next one
 * @e2e UI-deny — Explain that the member has no permission for the files
 * @e2e UI-flbd — Show the state, the provider and the uses of every file
 * @e2e UI-flso — Keep sorting, search and paging in the address
 * @e2e UI-flfc — Join two filters with a connector that can be changed
 * @e2e UI-flrm — Cancel a removal and keep a file in use with the reason
 * @e2e UI-flpv — Move through the preview with the keyboard, zoom and rotate
 * @e2e UI-fler — Load the file list again after a failure
 * @e2e UI-flrl — Open the files to a project manager without the apps
 */
"use client";

import { MediaProcessingStatus, FileProvider } from "@/graphql/types";

import { useMemo, useRef, useCallback, useState } from "react";
import { EntityDataGrid } from "@/shared/components/entity-data-grid/entity-data-grid";

import {
  ColDef,
  ModuleRegistry,
  AllCommunityModule,
  RowSelectionModule,
  GridStateModule,
  SelectionChangedEvent,
} from "ag-grid-community";
import type { CustomCellRendererProps } from "ag-grid-react";
import {
  LuCloudUpload as CloudUploadOutlined,
  LuTrash2 as DeleteOutlined,
  LuFile as FileOutlined,
} from "react-icons/lu";
import { DataLayout } from "@/layouts/data";
import { AddFilterButton, FilterWidget, type IFilterWidgetHandle } from "@/layouts/filters";
import { CursorPagination } from "@/ui-kit/cursor-pagination";
import { FloatingPanelStack } from "@/ui-kit/floating-panel-stack";
import type { ActionConfig } from "@/ui-kit/floating-panel-stack/core/types";
import type { PanelConfig } from "@/ui-kit/floating-panel-stack/data-page/floating-panel-stack";
import { useFormatBytes } from "@/shared/hooks/use-format-bytes";
import { usePageConfig, useAgGridTheme, useAgGridRowSelection } from "@/hooks";
import { filterSchema, mediaFilterTransformers } from "./filter-schema";
import { useFiles, useDeleteFiles, FileOrderField } from "../hooks";
import { useUploadMediaModal } from "../modals";
import { MediaPreview, useMediaPreview } from "../components/media-preview";
import type { ApiFile, ApiFileWhereInput, ApiFileOrderByInput } from "@/graphql/types";
import { Dash } from "@/shared/components/editor-grid";
import { TableCoverImage } from "@/shared/components/table-cover-image";
import { useIntl, FormattedMessage } from "react-intl";
import {
  Text,
  Badge,
  Button,
  ErrorState,
  EmptyState,
  Popover,
  PopoverContent,
  PopoverTrigger,
  useConfirm,
  useToast,
} from "zaytra/admin";

ModuleRegistry.registerModules([AllCommunityModule, RowSelectionModule, GridStateModule]);

// ============================================
// Sort Field Mapping
// ============================================

const sortFieldMapping: Record<string, FileOrderField> = {
  originalName: FileOrderField.OriginalName,
  mimeType: FileOrderField.MimeType,
  provider: FileOrderField.Provider,
  sizeBytes: FileOrderField.SizeBytes,
  createdAt: FileOrderField.CreatedAt,
};

// ============================================
// Cell Renderers
// ============================================

const FileCellRenderer = (props: CustomCellRendererProps<ApiFile>) => {
  const { data } = props;
  if (!data) {
    return null;
  }

  const isImage = data.mimeType?.startsWith("image/");

  return (
    <div className="flex gap-2 items-center">
      <TableCoverImage
        src={isImage ? data.url : null}
        alt={data.originalName ?? "File"}
        fallbackIcon={<FileOutlined />}
      />
      <Text strong truncate style={{ maxWidth: 200 }}>
        {data.originalName ?? "Untitled"}
      </Text>
    </div>
  );
};

const providerLabels: Record<FileProvider, string> = {
  [FileProvider.S3]: "admin.media.page.s3",
  [FileProvider.Youtube]: "admin.media.page.youtube",
  [FileProvider.Vimeo]: "admin.media.page.vimeo",
  [FileProvider.Url]: "admin.media.page.url",
  [FileProvider.Local]: "admin.media.page.local",
};

const ProviderCellRenderer = ({ value }: CustomCellRendererProps<ApiFile, FileProvider>) =>
  value ? (
    <Badge variant="outline">
      <FormattedMessage id={providerLabels[value]} />
    </Badge>
  ) : null;

const SizeCellRenderer = ({ value }: CustomCellRendererProps<ApiFile>) => {
  const formatBytes = useFormatBytes();
  // External media reports a size of "0": the file is not stored on the platform.
  const bytes = Number(value);
  return bytes > 0 ? <Text>{formatBytes(bytes)}</Text> : <Dash />;
};

const DateCellRenderer = (props: CustomCellRendererProps<ApiFile>) => {
  const intl = useIntl();
  const { value } = props;
  if (!value) {
    return <Dash />;
  }

  return <Text>{intl.formatDate(value, { year: "numeric", month: "short", day: "numeric" })}</Text>;
};

const entityTypeLabels: Record<string, { singular: string; plural: string }> = {
  user: { singular: "user", plural: "users" },
  organization: { singular: "organization", plural: "organizations" },
};

const formatEntityType = (entityType: string, count: number): string => {
  const labels = entityTypeLabels[entityType] ?? {
    singular: entityType,
    plural: `${entityType}s`,
  };
  return count === 1 ? labels.singular : labels.plural;
};

const ReferencesCellRenderer = (props: CustomCellRendererProps<ApiFile>) => {
  const { data } = props;
  const usage = data?.usage;

  if (!usage || usage.totalCount === 0) {
    return <Dash />;
  }

  const { byEntity, totalCount } = usage;

  if (byEntity.length === 1) {
    const { entityType, count } = byEntity[0];
    return (
      <Text>
        {count} {formatEntityType(entityType, count)}
      </Text>
    );
  }

  const popoverContent = (
    <div className="flex flex-col gap-1">
      {byEntity.map(({ entityType, count }) => (
        <Text key={entityType}>
          {count} {formatEntityType(entityType, count)}
        </Text>
      ))}
    </div>
  );

  return (
    <Popover>
      <PopoverTrigger asChild>
        <button type="button" className="cursor-pointer underline underline-offset-4">
          {totalCount} <FormattedMessage id="admin.media.page.references.inline" />
        </button>
      </PopoverTrigger>
      <PopoverContent side="bottom" className="w-auto max-w-sm p-3">
        {popoverContent}
      </PopoverContent>
    </Popover>
  );
};

// ============================================
// Page Component
// ============================================

export default function MediaPage() {
  const adminIntl = useIntl();
  const agGridTheme = useAgGridTheme();
  const gridRef = useRef<EntityDataGrid<ApiFile>>(null);
  const filterRef = useRef<IFilterWidgetHandle>(null);

  // Universal page config hook
  const {
    pageSize,
    pageSizeOptions,
    where,
    skipQuery,
    orderBy,
    first,
    last,
    after,
    before,
    filterWidgetProps,
    gridStateProps,
    onSortChanged,
    setPageSize,
    goToNextPage,
    goToPrevPage,
    getRangeStart,
    getRangeEnd,
  } = usePageConfig<ApiFile, ApiFileWhereInput, FileOrderField>({
    gridRef,
    storageKey: "media-grid-state",
    filterSchema,
    sortFieldMapping,
    defaultSort: [{ colId: "createdAt", sort: "desc" }],
    defaultPageSize: 20,
    searchField: "originalName",
    filterTransformers: mediaFilterTransformers,
  });

  const { files, totalCount, pageInfo, loading, error, refetch } = useFiles({
    first,
    last,
    after,
    before,
    where,
    orderBy: orderBy as ApiFileOrderByInput[] | undefined,
    skip: skipQuery,
  });

  // Pagination handlers
  const handleNextPage = useCallback(() => {
    if (pageInfo?.endCursor) {
      goToNextPage(pageInfo.endCursor);
    }
  }, [pageInfo?.endCursor, goToNextPage]);

  const handlePrevPage = useCallback(() => {
    if (pageInfo?.startCursor) {
      goToPrevPage(pageInfo.startCursor);
    }
  }, [pageInfo?.startCursor, goToPrevPage]);

  // Upload modal
  const { push: pushUploadModal } = useUploadMediaModal();

  const confirm = useConfirm();
  const toast = useToast();

  // Delete hook
  const { deleteFiles, loading: deleteLoading } = useDeleteFiles();

  // Media preview
  const mediaPreview = useMediaPreview(files);

  // Selection state
  const [selectedIds, setSelectedIds] = useState<string[]>([]);

  // Row selection with checkbox isolation
  const { rowSelection, selectionColumnDef, onCellClicked } = useAgGridRowSelection<ApiFile>({
    onRowAction: (data) => mediaPreview.openById(data.id),
  });

  // Handle selection changes
  const handleSelectionChanged = useCallback((event: SelectionChangedEvent<ApiFile>) => {
    const selectedRows = event.api.getSelectedRows();
    const ids = selectedRows.map((row) => row.id);
    setSelectedIds(ids);
  }, []);

  // Deselect all rows
  const deselectAll = useCallback(() => {
    gridRef.current?.api.deselectAll();
    setSelectedIds([]);
  }, []);

  // Deletes the selected files after confirmation; files that were not deleted stay selected.
  const handleDeleteSelected = useCallback(() => {
    const activeIds = selectedIds.filter((id) => {
      const file = files.find((f) => f.id === id);
      return file && !file.deletedAt;
    });
    if (activeIds.length === 0) {
      return;
    }

    void confirm({
      kind: "destructive",
      title: adminIntl.formatMessage(
        { id: "admin.core.entityGrid.confirmRemove" },
        { count: activeIds.length },
      ),
      okText: adminIntl.formatMessage({ id: "admin.core.entityGrid.remove" }),
      testId: "media-bulk-delete",
      onConfirm: async () => {
        const { failedIds, userErrors } = await deleteFiles(activeIds);
        if (failedIds.length === 0) {
          deselectAll();
        } else {
          gridRef.current?.api.forEachNode((node) =>
            node.setSelected(!!node.data && failedIds.includes(node.data.id)),
          );
          const summary = adminIntl.formatMessage(
            { id: "admin.media.page.deleteFailed" },
            { count: failedIds.length },
          );
          toast.error([summary, userErrors[0]?.message].filter(Boolean).join(" "));
        }
        refetch();
      },
    });
  }, [selectedIds, files, confirm, adminIntl, deleteFiles, deselectAll, refetch, toast]);

  const columnDefs = useMemo<ColDef<ApiFile>[]>(() => {
    return [
      {
        headerName: adminIntl.formatMessage({ id: "admin.media.page.file" }),
        field: "originalName",
        cellRenderer: FileCellRenderer,
        minWidth: 240,
        flex: 1,
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.processingStatus",
          defaultMessage: "Status",
        }),
        field: "processingStatus",
        width: 130,
        sortable: false,
        cellRenderer: ({ data }: CustomCellRendererProps<ApiFile>) =>
          data ? (
            <Badge
              variant={
                data.processingStatus === MediaProcessingStatus.Ready
                  ? "success"
                  : data.processingStatus === MediaProcessingStatus.Failed
                    ? "error"
                    : data.processingStatus === MediaProcessingStatus.Processing
                      ? "info"
                      : "muted"
              }
            >
              {
                {
                  [MediaProcessingStatus.Ready]: adminIntl.formatMessage({
                    id: "admin.media.page.processingStatus.ready",
                  }),
                  [MediaProcessingStatus.Pending]: adminIntl.formatMessage({
                    id: "admin.media.page.processingStatus.pending",
                  }),
                  [MediaProcessingStatus.Processing]: adminIntl.formatMessage({
                    id: "admin.media.page.processingStatus.processing",
                  }),
                  [MediaProcessingStatus.Failed]: adminIntl.formatMessage({
                    id: "admin.media.page.processingStatus.failed",
                  }),
                }[data.processingStatus]
              }
            </Badge>
          ) : null,
      },
      {
        headerName: adminIntl.formatMessage({ id: "admin.media.page.type" }),
        field: "mimeType",
        width: 150,
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.provider",
        }),
        field: "provider",
        cellRenderer: ProviderCellRenderer,
        width: 120,
      },
      {
        headerName: adminIntl.formatMessage({ id: "admin.media.page.size" }),
        field: "sizeBytes",
        cellRenderer: SizeCellRenderer,
        width: 110,
        headerClass: "ag-right-aligned-header",
        cellStyle: { display: "flex", alignItems: "center", justifyContent: "flex-end" },
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.created",
        }),
        field: "createdAt",
        cellRenderer: DateCellRenderer,
        width: 140,
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.references.label",
        }),
        field: "usage",
        cellRenderer: ReferencesCellRenderer,
        width: 140,
        resizable: false,
        sortable: false,
      },
    ];
  }, []);

  const defaultColDef = useMemo<ColDef>(
    () => ({
      resizable: true,
      sortable: true,
      comparator: () => 0,
      cellStyle: { display: "flex", alignItems: "center" },
    }),
    [],
  );

  const handleUpload = useCallback(() => {
    pushUploadModal({
      showLibrary: false,
      accept: "image/*,video/*",
      maxSize: 10,
      maxFiles: 20,
      onConfirm: () => {
        refetch();
      },
    });
  }, [pushUploadModal, refetch]);

  // Build selection actions with counts
  const selectionActions = useMemo<ActionConfig[]>(
    () => [
      {
        key: "delete",
        label: adminIntl.formatMessage({ id: "admin.media.page.delete" }),
        icon: <DeleteOutlined />,
        count: selectedIds.length,
        danger: true,
        loading: deleteLoading,
        onClick: handleDeleteSelected,
      },
    ],
    [deleteLoading, handleDeleteSelected, selectedIds.length],
  );

  // Build floating panels
  const panels = useMemo<PanelConfig[]>(() => {
    const result: PanelConfig[] = [];

    if (selectedIds.length > 0) {
      // oxlint-disable-next-line react/refs -- deselectAll is called on click, not during render
      result.push({
        type: "selection",
        count: selectedIds.length,
        actions: selectionActions,
        onDeselectAll: deselectAll,
      });
    }

    return result;
  }, [selectedIds.length, selectionActions, deselectAll]);

  const uploadButton = (
    <Button variant="outline" type="button" onClick={handleUpload}>
      <CloudUploadOutlined />
      <FormattedMessage id="admin.media.page.upload" />
    </Button>
  );

  return (
    <DataLayout
      fullWidth
      name="media"
      title={adminIntl.formatMessage({ id: "admin.media.page.media" })}
      count={totalCount}
      extra={
        <>
          <AddFilterButton widget={filterRef} />
          {uploadButton}
        </>
      }
    >
      <DataLayout.Toolbar left={<FilterWidget ref={filterRef} {...filterWidgetProps} />} />

      {error && files.length === 0 ? (
        <ErrorState description={error.message} onRetry={refetch} />
      ) : !loading && files.length === 0 ? (
        where ? (
          <EmptyState live title={<FormattedMessage id="admin.media.page.noMatches" />} />
        ) : (
          <EmptyState
            title={<FormattedMessage id="admin.media.page.empty" />}
            description={<FormattedMessage id="admin.media.page.emptyHint" />}
            action={uploadButton}
          />
        )
      ) : (
        <>
          <EntityDataGrid<ApiFile>
            gridRef={gridRef}
            domLayout="autoHeight"
            onRemove={(row) => deleteFiles([row.id])}
            onRemoved={refetch}
            externalSelectionPanel
            persistentCheckboxes
            actionsDisabled={deleteLoading}
            theme={agGridTheme}
            rowData={files}
            columnDefs={columnDefs}
            defaultColDef={defaultColDef}
            getRowId={(params) => params.data.id}
            rowHeight={52}
            loading={loading}
            rowSelection={rowSelection}
            selectionColumnDef={selectionColumnDef}
            suppressCellFocus
            suppressMovableColumns
            rowStyle={{ cursor: "pointer" }}
            {...gridStateProps}
            onSortChanged={onSortChanged}
            onCellClicked={onCellClicked}
            onSelectionChanged={handleSelectionChanged}
          />
          <CursorPagination
            total={totalCount}
            rangeStart={getRangeStart(files.length)}
            rangeEnd={getRangeEnd(files.length)}
            pageSize={pageSize}
            pageSizeOptions={pageSizeOptions}
            hasNext={pageInfo?.hasNextPage ?? false}
            hasPrev={pageInfo?.hasPreviousPage ?? false}
            onNext={handleNextPage}
            onPrev={handlePrevPage}
            onPageSizeChange={setPageSize}
          />
        </>
      )}

      <MediaPreview
        items={files}
        visible={mediaPreview.visible}
        currentIndex={mediaPreview.currentIndex}
        onClose={mediaPreview.close}
        onIndexChange={mediaPreview.setCurrentIndex}
      />

      <FloatingPanelStack panels={panels} />
    </DataLayout>
  );
}
