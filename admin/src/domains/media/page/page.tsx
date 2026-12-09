"use client";

import { MediaProcessingStatus } from "@/graphql/types";

import { useMemo, useRef, useCallback, useState, type ReactNode } from "react";
import { Typography, Flex, Tag, Button, Popover } from "antd";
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
import { FilterWidget } from "@/layouts/filters";
import { CursorPagination } from "@/ui-kit/cursor-pagination";
import { FloatingPanelStack } from "@/ui-kit/floating-panel-stack";
import type { ActionConfig } from "@/ui-kit/floating-panel-stack/core/types";
import type { PanelConfig } from "@/ui-kit/floating-panel-stack/data-page/floating-panel-stack";
import { usePageConfig, useAgGridTheme, useAgGridRowSelection } from "@/hooks";
import { filterSchema, mediaFilterTransformers } from "./filter-schema";
import { useFiles, useDeleteFiles, FileOrderField } from "../hooks";
import { useUploadMediaModal } from "../modals";
import { MediaPreview, useMediaPreview } from "../components/media-preview";
import type { ApiFile, ApiFileWhereInput, ApiFileOrderByInput } from "@/graphql/types";
import { FileProvider } from "@/graphql/types";
import { Dash } from "@/shared/components/editor-grid";
import { TableCoverImage } from "@/shared/components/table-cover-image";
import { useIntl, FormattedMessage } from "react-intl";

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
    <Flex align="center" gap="small">
      <TableCoverImage
        src={isImage ? data.url : null}
        alt={data.originalName ?? "File"}
        fallbackIcon={<FileOutlined />}
      />
      <Typography.Text strong ellipsis style={{ maxWidth: 200 }}>
        {data.originalName ?? "Untitled"}
      </Typography.Text>
    </Flex>
  );
};

const ProviderCellRenderer = (props: CustomCellRendererProps<ApiFile>) => {
  const adminIntl = useIntl();
  const { value } = props;
  const config: Record<string, { color: string; label: ReactNode }> = {
    [FileProvider.S3]: {
      color: "orange",
      label: adminIntl.formatMessage({ id: "admin.media.page.s3" }),
    },
    [FileProvider.Youtube]: {
      color: "red",
      label: adminIntl.formatMessage({ id: "admin.media.page.youtube" }),
    },
    [FileProvider.Vimeo]: {
      color: "blue",
      label: adminIntl.formatMessage({ id: "admin.media.page.vimeo" }),
    },
    [FileProvider.Url]: {
      color: "purple",
      label: adminIntl.formatMessage({ id: "admin.media.page.url" }),
    },
    [FileProvider.Local]: {
      color: "default",
      label: adminIntl.formatMessage({ id: "admin.media.page.local" }),
    },
  };
  const { color, label } = config[value] || config[FileProvider.Local];
  return (
    <Tag variant="outlined" color={color}>
      {label}
    </Tag>
  );
};

const SizeCellRenderer = (props: CustomCellRendererProps<ApiFile>) => {
  const { value } = props;
  if (!value || value === 0) {
    return <Dash />;
  }

  const formatBytes = (bytes: number): string => {
    if (bytes === 0) {
      return "0 B";
    }
    const k = 1024;
    const sizes = ["B", "KB", "MB", "GB"];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / Math.pow(k, i)).toFixed(1))} ${sizes[i]}`;
  };

  return <Typography.Text>{formatBytes(value)}</Typography.Text>;
};

const DateCellRenderer = (props: CustomCellRendererProps<ApiFile>) => {
  const { value } = props;
  if (!value) {
    return <Dash />;
  }

  const date = new Date(value);
  return (
    <Typography.Text>
      {date.toLocaleDateString("en-US", {
        year: "numeric",
        month: "short",
        day: "numeric",
      })}
    </Typography.Text>
  );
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
      <Typography.Text>
        {count} {formatEntityType(entityType, count)}
      </Typography.Text>
    );
  }

  const popoverContent = (
    <Flex vertical gap={4}>
      {byEntity.map(({ entityType, count }) => (
        <Typography.Text key={entityType}>
          {count} {formatEntityType(entityType, count)}
        </Typography.Text>
      ))}
    </Flex>
  );

  return (
    <Popover content={popoverContent} trigger="click" placement="bottom">
      <Typography.Link style={{ cursor: "pointer" }}>
        {totalCount} <FormattedMessage id="admin.media.page.references.inline" />
      </Typography.Link>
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

  const { files, totalCount, pageInfo, loading, refetch } = useFiles({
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

  // Delete selected files
  const handleDeleteSelected = useCallback(async () => {
    const activeIds = selectedIds.filter((id) => {
      const file = files.find((f) => f.id === id);
      return file && !file.deletedAt;
    });
    if (activeIds.length === 0) {
      return;
    }

    await deleteFiles(activeIds);
    deselectAll();
    refetch();
  }, [selectedIds, files, deselectAll, deleteFiles, refetch]);

  const columnDefs = useMemo<ColDef<ApiFile>[]>(() => {
    return [
      {
        headerName: adminIntl.formatMessage({ id: "admin.media.page.file" }),
        field: "originalName",
        cellRenderer: FileCellRenderer,
        minWidth: 300,
        flex: 1,
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.processingStatus",
          defaultMessage: "Status",
        }),
        field: "processingStatus",
        minWidth: 130,
        sortable: false,
        cellRenderer: ({ data }: CustomCellRendererProps<ApiFile>) =>
          data ? (
            <Tag
              variant="outlined"
              color={
                data.processingStatus === MediaProcessingStatus.Ready
                  ? "success"
                  : data.processingStatus === MediaProcessingStatus.Failed
                    ? "error"
                    : data.processingStatus === MediaProcessingStatus.Processing
                      ? "processing"
                      : "default"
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
            </Tag>
          ) : null,
      },
      {
        headerName: adminIntl.formatMessage({ id: "admin.media.page.type" }),
        field: "mimeType",
        minWidth: 150,
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.provider",
        }),
        field: "provider",
        cellRenderer: ProviderCellRenderer,
        minWidth: 100,
      },
      {
        headerName: adminIntl.formatMessage({ id: "admin.media.page.size" }),
        field: "sizeBytes",
        cellRenderer: SizeCellRenderer,
        minWidth: 100,
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.created",
        }),
        field: "createdAt",
        cellRenderer: DateCellRenderer,
        minWidth: 120,
      },
      {
        headerName: adminIntl.formatMessage({
          id: "admin.media.page.references.label",
        }),
        field: "usage",
        cellRenderer: ReferencesCellRenderer,
        minWidth: 120,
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

  return (
    <DataLayout
      fullWidth
      name="media"
      title={adminIntl.formatMessage({ id: "admin.media.page.media" })}
      count={totalCount}
      extra={
        <Button icon={<CloudUploadOutlined />} onClick={handleUpload}>
          <FormattedMessage id="admin.media.page.upload" />
        </Button>
      }
    >
      <DataLayout.Toolbar left={<FilterWidget {...filterWidgetProps} />} />

      <div
        style={{
          height: "100%",
          paddingBottom: 16,
          display: "flex",
          flexDirection: "column",
        }}
      >
        <div style={{ flex: 1 }}>
          <EntityDataGrid<ApiFile>
            gridRef={gridRef}
            onRemove={(row) => deleteFiles([row.id])}
            onRemoved={refetch}
            externalSelectionPanel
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
        </div>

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
      </div>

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
