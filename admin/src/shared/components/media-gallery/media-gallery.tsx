"use client";

import { formatAdminMessage } from "@/localization";

import { useCallback, useMemo, useState, CSSProperties, ReactNode } from "react";
import {
  LuPlus as PlusOutlined,
  LuTrash2 as DeleteOutlined,
  LuStar as StarOutlined,
  LuStar as StarFilled,
  LuEllipsis as MoreOutlined,
  LuEye as EyeOutlined,
  LuUpload as UploadOutlined,
  LuLayoutGrid as AppstoreOutlined,
  LuList as UnorderedListOutlined,
  LuGripVertical as HolderOutlined,
  LuPencil as EditOutlined,
} from "react-icons/lu";
import { FeaturedBadge } from "@/ui-kit/featured-badge";
import {
  cn,
  EmptyState,
  Button,
  Text,
  Tooltip,
  TooltipTrigger,
  TooltipContent,
  Section,
  ActionMenu,
  type ActionMenuItem,
  CountBadge,
} from "zaytra/admin";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
  DragOverlay,
  DragEndEvent,
  DragStartEvent,
  closestCenter,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  sortableKeyboardCoordinates,
  rectSortingStrategy,
  verticalListSortingStrategy,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { useUploadMediaModal } from "@/domains/media/modals";
import { MediaPreview } from "@/domains/media/components/media-preview";
import { mediaGalleryStyles as styles } from "./styles";
import type { IMediaGalleryProps, ViewMode } from "./types";
import type { ApiFile } from "@/graphql/types";
import { useFormatBytes } from "@/shared/hooks/use-format-bytes";
import { useIntl, FormattedMessage } from "react-intl";

// ============================================================================
// Helpers
// ============================================================================

const getFileName = (file: ApiFile): string => file.originalName || file.id;
const getFileSize = (file: ApiFile): number => Number(file.sizeBytes) || 0;
const getFileExt = (file: ApiFile): string => file.ext?.toUpperCase() || "";

const MediaThumbnail = ({ item, className }: { item: ApiFile; className: string }) => {
  const isVideo = item.mimeType?.startsWith("video/") ?? false;

  return isVideo ? (
    <video
      src={item.url}
      className={className}
      muted
      playsInline
      preload="metadata"
      aria-label={getFileName(item)}
    />
  ) : (
    <img src={item.url} alt={getFileName(item)} className={className} />
  );
};

// ============================================================================
// SortableGridItem Component
// ============================================================================

interface ISortableGridItemProps {
  item: ApiFile;
  index: number;
  isFeatured: boolean;
  onSetFeatured: (item: ApiFile) => void;
  onDelete: (id: string) => void;
  onPreview?: (item: ApiFile, index: number) => void;
  allowDelete: boolean;
  allowSetFeatured: boolean;
  selectionMode: boolean;
  selected: boolean;
  onSelectedChange: (id: string, selected: boolean) => void;
  badge?: ReactNode;
  customMenuItems?: ActionMenuItem[];
  onEditItem?: (item: ApiFile, index: number) => void;
  editItemLabel: string;
}

const SortableGridItem = ({
  item,
  index,
  isFeatured,
  onSetFeatured,
  onDelete,
  onPreview,
  allowDelete,
  allowSetFeatured,
  selectionMode,
  selected,
  badge,
  customMenuItems,
  onEditItem,
  editItemLabel,
}: ISortableGridItemProps) => {
  const formatBytes = useFormatBytes();
  const adminIntl = useIntl();
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
    activeIndex,
    overIndex,
    rect,
  } = useSortable({ id: item.id });

  const gap = 8;

  const getTransform = () => {
    if (!transform || !rect.current) {
      return transform;
    }

    const getPrimaryIndexTransform = (r: { width: number; height: number }) => ({
      ...transform,
      x: (transform?.x || 0) + r.width / 2 + gap / 2,
      y: (transform?.y || 0) + r.height / 2 + gap / 2,
    });

    const getSecondaryIndexTransform = (r: { width: number; height: number }) => ({
      ...transform,
      x: (transform?.x || 0) - r.width / 4 - gap / 4,
      y: (transform?.y || 0) - r.height / 4 - gap / 4,
    });

    if (index === activeIndex && activeIndex !== 0 && overIndex === 0) {
      return getPrimaryIndexTransform(rect.current);
    } else if (index === 0 && activeIndex !== 0 && overIndex === 0) {
      return getSecondaryIndexTransform(rect.current);
    } else if (activeIndex === 0 && overIndex !== 0 && index <= 1) {
      return index === 0
        ? getSecondaryIndexTransform(rect.current)
        : getPrimaryIndexTransform(rect.current);
    }

    return transform;
  };

  const style: CSSProperties = {
    transform: CSS.Transform.toString(getTransform()),
    transition,
    width: "100%",
    height: "100%",
    aspectRatio: "1/1",
    pointerEvents: isDragging ? "none" : "auto",
  };

  const name = getFileName(item);
  const domainItems: ActionMenuItem[] = [
    ...(onEditItem
      ? [
          {
            key: "editItem",
            label: editItemLabel,
            icon: <EditOutlined />,
            "data-testid": `entity-media-edit-menu-item-${item.id}`,
            onClick: () => onEditItem(item, index),
          },
        ]
      : []),
    ...(customMenuItems ?? []),
  ];
  const actionItems: ActionMenuItem[] = [
    ...(onPreview
      ? [
          {
            key: "preview",
            label: adminIntl.formatMessage({
              id: "admin.media.entityMediaGallery.preview",
            }),
            icon: <EyeOutlined />,
            "data-testid": `entity-media-preview-menu-item-${item.id}`,
            onClick: () => onPreview(item, index),
          },
        ]
      : []),
    ...(allowSetFeatured && !isFeatured
      ? [
          {
            key: "setFeatured",
            label: adminIntl.formatMessage({
              id: "admin.media.entityMediaGallery.setAsFeatured",
            }),
            icon: <StarOutlined />,
            "data-testid": `entity-media-set-featured-menu-item-${item.id}`,
            onClick: () => onSetFeatured(item),
          },
        ]
      : []),
    ...(domainItems.length > 0
      ? [
          ...(onPreview || (allowSetFeatured && !isFeatured) ? [{ type: "divider" as const }] : []),
          ...domainItems,
        ]
      : []),
    ...(allowDelete
      ? [
          { type: "divider" as const },
          {
            key: "delete",
            label: adminIntl.formatMessage({
              id: "admin.media.entityMediaGallery.delete",
            }),
            icon: <DeleteOutlined />,
            danger: true,
            "data-testid": `entity-media-delete-menu-item-${item.id}`,
            onClick: () => onDelete(item.id),
          },
        ]
      : []),
  ];
  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={cn(
        styles.mediaItem,
        selected && !selectionMode && styles.mediaItemSelected,
        isDragging && styles.mediaItemDragging,
      )}
      data-testid={`entity-media-grid-item-${item.id}`}
    >
      {isFeatured && <FeaturedBadge />}

      {badge ? <div className={styles.itemBadge}>{badge}</div> : null}

      <MediaThumbnail item={item} className={styles.mediaImage} />

      {actionItems.length > 0 && (
        <div className={cn(styles.mediaActions, "media-actions")}>
          <ActionMenu items={actionItems}>
            <Button
              variant="outline"
              size="icon-sm"
              type="button"
              className="rounded-full"
              aria-label={adminIntl.formatMessage(
                {
                  id: "admin.media.entityMediaGallery.actionsForValue0",
                },
                { value0: name },
              )}
              data-testid={`entity-media-actions-button-${item.id}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            >
              <MoreOutlined />
            </Button>
          </ActionMenu>
        </div>
      )}

      <div className={styles.fileInfo}>
        {name} - {formatBytes(getFileSize(item))}
      </div>
    </div>
  );
};

// ============================================================================
// SortableListItem Component
// ============================================================================

interface ISortableListItemProps {
  item: ApiFile;
  index: number;
  isFeatured: boolean;
  featuredLabel: string;
  onSetFeatured: (item: ApiFile) => void;
  onDelete: (id: string) => void;
  onPreview?: (item: ApiFile, index: number) => void;
  allowDelete: boolean;
  allowSetFeatured: boolean;
  selectionMode: boolean;
  selected: boolean;
  onSelectedChange: (id: string, selected: boolean) => void;
  selectionAction?: "add" | "remove";
  sortableDisabled?: boolean;
  listMeta?: ReactNode;
  customMenuItems?: ActionMenuItem[];
  onEditItem?: (item: ApiFile, index: number) => void;
  editItemLabel: string;
}

const SortableListItem = ({
  item,
  index,
  isFeatured,
  featuredLabel,
  onSetFeatured,
  onDelete,
  onPreview,
  allowDelete,
  allowSetFeatured,
  selectionMode,
  selected,
  onSelectedChange,
  selectionAction,
  sortableDisabled = false,
  listMeta,
  customMenuItems,
  onEditItem,
  editItemLabel,
}: ISortableListItemProps) => {
  const formatBytes = useFormatBytes();
  const adminIntl = useIntl();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: item.id,
    disabled: sortableDisabled,
  });

  const style: CSSProperties = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  const name = getFileName(item);
  const ext = getFileExt(item);
  const showRemoveButton = selectionMode ? selectionAction === "remove" : allowDelete;
  const showAddButton = selectionMode && selectionAction === "add";
  const domainItems: ActionMenuItem[] = [
    ...(onEditItem
      ? [
          {
            key: "editItem",
            label: editItemLabel,
            icon: <EditOutlined />,
            "data-testid": `entity-media-edit-menu-item-${item.id}`,
            onClick: () => onEditItem(item, index),
          },
        ]
      : []),
    ...(customMenuItems ?? []),
  ];

  return (
    <div
      ref={setNodeRef}
      style={style}
      {...listeners}
      {...attributes}
      className={cn(
        styles.listItem,
        selected && !selectionMode && styles.listItemSelected,
        selectionMode && styles.listItemSelectionMode,
        sortableDisabled && styles.listItemStatic,
        isDragging && styles.listItemDragging,
      )}
      data-testid={`entity-media-list-item-${item.id}`}
    >
      <div className={styles.listItemMedia}>
        <div className={styles.dragHandle}>
          <HolderOutlined />
        </div>
        <MediaThumbnail item={item} className={styles.listItemImage} />
      </div>

      <div className={styles.listItemInfo}>
        <Text className={styles.listItemName}>{name}</Text>
        <div className={styles.listItemMeta}>
          <span>{formatBytes(getFileSize(item))}</span>
          {ext && <span>{ext}</span>}
          {listMeta}
          {isFeatured && (
            <Text tone="success" style={{ fontSize: 12 }}>
              <StarFilled style={{ marginRight: 4 }} />
              {featuredLabel}
            </Text>
          )}
        </div>
      </div>

      <div className={styles.listItemActions}>
        {domainItems.length > 0 && (
          <ActionMenu items={domainItems}>
            <Button
              variant="ghost"
              size="icon-sm"
              type="button"
              aria-label={editItemLabel}
              data-testid={`entity-media-actions-button-${item.id}`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
            >
              <MoreOutlined />
            </Button>
          </ActionMenu>
        )}
        {onPreview && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={adminIntl.formatMessage(
                  {
                    id: "admin.media.entityMediaGallery.previewValue0",
                  },
                  { value0: name },
                )}
                data-testid={`entity-media-preview-button-${item.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onPreview(item, index);
                }}
              >
                <EyeOutlined />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {adminIntl.formatMessage({
                id: "admin.media.entityMediaGallery.preview",
              })}
            </TooltipContent>
          </Tooltip>
        )}

        {allowSetFeatured && !isFeatured && !showAddButton && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={adminIntl.formatMessage(
                  {
                    id: "admin.media.entityMediaGallery.setValue0AsFeatured",
                  },
                  { value0: name },
                )}
                data-testid={`entity-media-set-featured-button-${item.id}`}
                onClick={(e) => {
                  e.stopPropagation();
                  onSetFeatured(item);
                }}
              >
                <StarOutlined />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {adminIntl.formatMessage({
                id: "admin.media.entityMediaGallery.setAsFeatured",
              })}
            </TooltipContent>
          </Tooltip>
        )}

        {showRemoveButton && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={adminIntl.formatMessage(
                  {
                    id: "admin.media.entityMediaGallery.value0Value1",
                  },
                  { value0: selectionMode ? "Remove" : "Delete", value1: name },
                )}
                data-testid={`entity-media-delete-button-${item.id}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  if (selectionMode) {
                    onSelectedChange(item.id, false);
                  } else {
                    onDelete(item.id);
                  }
                }}
              >
                <DeleteOutlined />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {selectionMode
                ? adminIntl.formatMessage({
                    id: "admin.media.entityMediaGallery.remove",
                  })
                : adminIntl.formatMessage({
                    id: "admin.media.entityMediaGallery.delete",
                  })}
            </TooltipContent>
          </Tooltip>
        )}

        {showAddButton && (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="ghost"
                size="icon-sm"
                type="button"
                aria-label={adminIntl.formatMessage(
                  {
                    id: "admin.media.entityMediaGallery.addValue0",
                  },
                  { value0: name },
                )}
                data-testid={`entity-media-add-button-${item.id}`}
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  onSelectedChange(item.id, true);
                }}
              >
                <PlusOutlined />
              </Button>
            </TooltipTrigger>
            <TooltipContent>
              {adminIntl.formatMessage({
                id: "admin.media.entityMediaGallery.add",
              })}
            </TooltipContent>
          </Tooltip>
        )}
      </div>
    </div>
  );
};

// ============================================================================
// ListItemPreview (for DragOverlay)
// ============================================================================

interface IListItemPreviewProps {
  item: ApiFile;
  isFeatured: boolean;
  featuredLabel: string;
}

const ListItemPreview = ({ item, isFeatured, featuredLabel }: IListItemPreviewProps) => {
  const formatBytes = useFormatBytes();
  const name = getFileName(item);
  const ext = getFileExt(item);

  return (
    <div
      className={styles.listItem}
      style={{
        boxShadow: "0 10px 15px -3px rgb(0 0 0 / 0.1), 0 4px 6px -4px rgb(0 0 0 / 0.1)",
        cursor: "grabbing",
      }}
    >
      <div className={styles.listItemMedia}>
        <div className={styles.dragHandle}>
          <HolderOutlined />
        </div>
        <MediaThumbnail item={item} className={styles.listItemImage} />
      </div>
      <div className={styles.listItemInfo}>
        <Text className={styles.listItemName}>{name}</Text>
        <div className={styles.listItemMeta}>
          <span>{formatBytes(getFileSize(item))}</span>
          {ext && <span>{ext}</span>}
          {isFeatured && (
            <Text tone="success" style={{ fontSize: 12 }}>
              <StarFilled style={{ marginRight: 4 }} />
              {featuredLabel}
            </Text>
          )}
        </div>
      </div>
    </div>
  );
};

// ============================================================================
// Main Component
// ============================================================================

export const MediaGallery = ({
  value,
  onChange,
  viewMode: controlledViewMode,
  onViewModeChange,
  showViewSwitcher = false,
  showUpload = true,
  showUploadButtonInHeader = false,
  allowDelete = true,
  allowSetFeatured = true,
  selectionMode = false,
  selectedIds = [],
  onSelectedIdsChange,
  onPreview: externalOnPreview,
  accept = "image/*",
  maxSize = 50,
  maxFiles,
  emptyMessage = "admin.media.entityMediaGallery.noMediaFilesYet",
  featuredLabel: featuredLabelMessage = "admin.media.entityMediaGallery.featured",
  hasFeatured = true,
  minCells = 13,
  title,
  headerExtra,
  renderItemBadge,
  renderListMeta,
  getItemMenuItems,
  onEditItem,
  editItemLabel: editItemLabelMessage = "admin.media.entityMediaGallery.editDetails",
}: IMediaGalleryProps) => {
  const adminIntl = useIntl();
  const featuredLabel = formatAdminMessage(adminIntl, featuredLabelMessage);
  const editItemLabel = formatAdminMessage(adminIntl, editItemLabelMessage);
  const { push: openUploadModal } = useUploadMediaModal();
  const [internalViewMode, setInternalViewMode] = useState<ViewMode>("grid");
  const [activeId, setActiveId] = useState<string | null>(null);
  const [previewVisible, setPreviewVisible] = useState(false);
  const [previewCurrent, setPreviewCurrent] = useState(0);

  const viewMode = controlledViewMode ?? internalViewMode;
  const setViewMode = onViewModeChange ?? setInternalViewMode;
  const selectedIdSet = useMemo(() => new Set(selectedIds), [selectedIds]);
  const selectedItems = useMemo(
    () => value.filter((item) => selectedIdSet.has(item.id)),
    [selectedIdSet, value],
  );
  const unselectedItems = useMemo(
    () => value.filter((item) => !selectedIdSet.has(item.id)),
    [selectedIdSet, value],
  );

  // Handle files uploaded or selected in the media modal
  const handleUploadModalConfirm = useCallback(
    (files: ApiFile[]) => {
      const next = [...value, ...files];
      onChange(maxFiles ? next.slice(0, maxFiles) : next);
    },
    [maxFiles, value, onChange],
  );

  // Open upload modal handler
  const handleOpenUploadModal = useCallback(() => {
    openUploadModal({
      accept,
      maxSize,
      maxFiles: maxFiles ? Math.max(0, maxFiles - value.length) : undefined,
      excludeIds: value.map((item) => item.id),
      onConfirm: handleUploadModalConfirm,
    });
  }, [openUploadModal, accept, handleUploadModalConfirm, maxFiles, maxSize, value]);

  const activeItem = value.find((it) => it.id === activeId);
  const activeIndex = activeItem ? value.indexOf(activeItem) : -1;

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: {
        distance: 1,
      },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragStart = (event: DragStartEvent) => {
    if (!event?.active?.id) {
      return;
    }
    setActiveId(event.active.id as string);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    setActiveId(null);

    const { active, over } = event;
    if (over && active.id !== over.id) {
      const ids = value.map((it) => it.id);
      const oldIndex = ids.indexOf(active.id as string);
      const newIndex = ids.indexOf(over.id as string);

      onChange(arrayMove(value, oldIndex, newIndex));
    }
  };

  const handleSetFeatured = useCallback(
    (item: ApiFile) => {
      const filtered = value.filter((i) => i.id !== item.id);
      onChange([item, ...filtered]);
    },
    [value, onChange],
  );

  const handleDelete = useCallback(
    (id: string) => {
      onChange(value.filter((m) => m.id !== id));
    },
    [value, onChange],
  );

  const handleSelectedChange = useCallback(
    (id: string, selected: boolean) => {
      if (!onSelectedIdsChange) {
        return;
      }

      const nextIds = selected
        ? Array.from(new Set([...selectedIds, id]))
        : selectedIds.filter((selectedId) => selectedId !== id);
      const nextSelectedIdSet = new Set(nextIds);
      const targetItem = value.find((item) => item.id === id);
      const nextSelectedItems = value.filter((item) => nextSelectedIdSet.has(item.id));
      const nextUnselectedItems = value.filter((item) => !nextSelectedIdSet.has(item.id));

      if (targetItem) {
        onChange([
          ...nextSelectedItems,
          ...(selected
            ? nextUnselectedItems
            : [targetItem, ...nextUnselectedItems.filter((item) => item.id !== id)]),
        ]);
      }
      onSelectedIdsChange(nextIds);
    },
    [onChange, onSelectedIdsChange, selectedIds, value],
  );

  const handlePreview = useCallback(
    (item: ApiFile, index: number) => {
      if (externalOnPreview) {
        externalOnPreview(item, index);
      } else {
        setPreviewCurrent(index);
        setPreviewVisible(true);
      }
    },
    [externalOnPreview],
  );

  const hasMedia = value.length > 0;
  const addMediaLabel = adminIntl.formatMessage({
    id: "admin.core.addFromGalleryButton.addFromGallery",
  });
  const canAddMedia = showUpload && (maxFiles === undefined || value.length < maxFiles);

  const renderHeader = () => {
    if (!hasMedia || (!showViewSwitcher && !(canAddMedia && showUploadButtonInHeader))) {
      return null;
    }

    return (
      <div className="flex gap-2 items-center justify-end" style={{ marginBottom: 12 }}>
        {canAddMedia && showUploadButtonInHeader ? (
          <Button variant="outline" size="sm" type="button" onClick={handleOpenUploadModal}>
            <UploadOutlined />
            <FormattedMessage id="admin.media.entityMediaGallery.upload" />
          </Button>
        ) : null}
        {showViewSwitcher && (
          <div className="flex">
            <Button
              variant={viewMode === "grid" ? "default" : "outline"}
              size="icon-sm"
              type="button"
              className="rounded-r-none"
              aria-pressed={viewMode === "grid"}
              aria-label={adminIntl.formatMessage({
                id: "admin.media.entityMediaGallery.gridView",
              })}
              data-testid="entity-media-grid-view-button"
              onClick={() => setViewMode("grid")}
            >
              <AppstoreOutlined />
            </Button>
            <Button
              variant={viewMode === "list" ? "default" : "outline"}
              size="icon-sm"
              type="button"
              className="-ml-px rounded-l-none"
              aria-pressed={viewMode === "list"}
              aria-label={adminIntl.formatMessage({
                id: "admin.media.entityMediaGallery.listView",
              })}
              data-testid="entity-media-list-view-button"
              onClick={() => setViewMode("list")}
            >
              <UnorderedListOutlined />
            </Button>
          </div>
        )}
      </div>
    );
  };

  return (
    <Section
      title={title}
      extra={title ? <CountBadge count={value.length} showZero /> : undefined}
      actions={
        headerExtra || canAddMedia ? (
          <div className="flex gap-2 items-center">
            {headerExtra}
            {canAddMedia && (
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="outline"
                    size="icon-sm"
                    type="button"
                    aria-label={addMediaLabel}
                    onClick={handleOpenUploadModal}
                  >
                    <PlusOutlined />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{addMediaLabel}</TooltipContent>
              </Tooltip>
            )}
          </div>
        ) : undefined
      }
    >
      <DndContext
        sensors={sensors}
        collisionDetection={closestCenter}
        onDragStart={handleDragStart}
        onDragEnd={handleDragEnd}
      >
        {renderHeader()}

        {/* Empty state with upload button */}
        {!hasMedia && canAddMedia && (
          <div
            className={styles.emptyUploadArea}
            data-testid="entity-media-empty-upload-area"
            onClick={handleOpenUploadModal}
            role="button"
            tabIndex={0}
            onKeyDown={(e) => {
              if (e.key === "Enter" || e.key === " ") {
                handleOpenUploadModal();
              }
            }}
          >
            <div className="flex flex-col items-center justify-center">
              <UploadOutlined className={styles.draggerIcon} />
              <Text strong className={styles.draggerTitle}>
                <FormattedMessage id="admin.media.entityMediaGallery.uploadMedia" />
              </Text>
              <Text tone="secondary">
                <FormattedMessage id="admin.media.entityMediaGallery.clickToUploadImagesOrVideos" />
              </Text>
            </div>
          </div>
        )}

        {/* Empty state without upload */}
        {!hasMedia && !canAddMedia && (
          <div className={styles.emptyContainer}>
            <EmptyState title={formatAdminMessage(adminIntl, emptyMessage)} />
          </div>
        )}

        {/* Grid view */}
        {hasMedia && viewMode === "grid" && (
          <>
            <div className={styles.mediaGrid}>
              <SortableContext items={value.map((it) => it.id)} strategy={rectSortingStrategy}>
                {value.map((item, idx) => (
                  <SortableGridItem
                    key={item.id}
                    item={item}
                    index={idx}
                    isFeatured={hasFeatured && idx === 0}
                    onSetFeatured={handleSetFeatured}
                    onDelete={handleDelete}
                    onPreview={handlePreview}
                    allowDelete={allowDelete}
                    allowSetFeatured={allowSetFeatured}
                    selectionMode={selectionMode}
                    selected={selectedIdSet.has(item.id)}
                    onSelectedChange={handleSelectedChange}
                    badge={renderItemBadge?.(item, idx)}
                    customMenuItems={getItemMenuItems?.(item, idx)}
                    onEditItem={onEditItem}
                    editItemLabel={editItemLabel}
                  />
                ))}
              </SortableContext>

              {canAddMedia && (
                <div className={styles.uploadCell}>
                  <div
                    className={styles.uploadArea}
                    data-testid="entity-media-upload-area"
                    onClick={handleOpenUploadModal}
                    role="button"
                    tabIndex={0}
                    onKeyDown={(e) => {
                      if (e.key === "Enter" || e.key === " ") {
                        handleOpenUploadModal();
                      }
                    }}
                  >
                    <PlusOutlined className={styles.uploadIcon} />
                    <Text className={styles.uploadText}>
                      <FormattedMessage id="admin.media.entityMediaGallery.upload" />
                    </Text>
                  </div>
                </div>
              )}

              {/* Overlay with placeholder cells */}
              <div className={styles.mediaGridOverlay}>
                {Array.from({
                  length: value.length + (canAddMedia ? 1 : 0),
                }).map((_, idx) => (
                  <div key={`spacer-${idx}`} className={styles.spacerCell} />
                ))}
                {Array.from({
                  length: Math.max(0, minCells - value.length - (canAddMedia ? 1 : 0)),
                }).map((_, idx) => (
                  <div key={`placeholder-${idx}`} className={styles.placeholderCell} />
                ))}
              </div>
            </div>
          </>
        )}

        {/* Selection list view */}
        {hasMedia && viewMode === "list" && selectionMode && (
          <div className={styles.listContainer}>
            <div className={styles.listSection}>
              <Text tone="secondary" className={styles.listSectionTitle}>
                <FormattedMessage id="admin.media.entityMediaGallery.active" />
              </Text>
              {selectedItems.length > 0 ? (
                <SortableContext
                  items={selectedItems.map((it) => it.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {selectedItems.map((item, idx) => (
                    <SortableListItem
                      key={item.id}
                      item={item}
                      index={idx}
                      isFeatured={hasFeatured && idx === 0}
                      featuredLabel={featuredLabel}
                      onSetFeatured={handleSetFeatured}
                      onDelete={handleDelete}
                      onPreview={handlePreview}
                      allowDelete
                      allowSetFeatured={allowSetFeatured}
                      selectionMode={selectionMode}
                      selected
                      onSelectedChange={handleSelectedChange}
                      selectionAction="remove"
                      listMeta={renderListMeta?.(item, idx)}
                      customMenuItems={getItemMenuItems?.(item, idx)}
                      onEditItem={onEditItem}
                      editItemLabel={editItemLabel}
                    />
                  ))}
                </SortableContext>
              ) : (
                <div className={styles.emptySelectionState}>
                  <Text tone="secondary">
                    <FormattedMessage id="admin.media.entityMediaGallery.noActiveMediaSelected" />
                  </Text>
                </div>
              )}
            </div>

            <div className={styles.listSection}>
              <Text tone="secondary" className={styles.listSectionTitle}>
                <FormattedMessage id="admin.media.entityMediaGallery.available" />
              </Text>
              {unselectedItems.length > 0 ? (
                <SortableContext
                  items={unselectedItems.map((it) => it.id)}
                  strategy={verticalListSortingStrategy}
                >
                  {unselectedItems.map((item, idx) => (
                    <SortableListItem
                      key={item.id}
                      item={item}
                      index={selectedItems.length + idx}
                      isFeatured={false}
                      featuredLabel={featuredLabel}
                      onSetFeatured={handleSetFeatured}
                      onDelete={handleDelete}
                      onPreview={handlePreview}
                      allowDelete={false}
                      allowSetFeatured={false}
                      selectionMode={selectionMode}
                      selected={false}
                      onSelectedChange={handleSelectedChange}
                      selectionAction="add"
                      sortableDisabled
                      listMeta={renderListMeta?.(item, selectedItems.length + idx)}
                      customMenuItems={getItemMenuItems?.(item, selectedItems.length + idx)}
                      onEditItem={onEditItem}
                      editItemLabel={editItemLabel}
                    />
                  ))}
                </SortableContext>
              ) : (
                <div className={styles.emptySelectionState}>
                  <Text tone="secondary">
                    <FormattedMessage id="admin.media.entityMediaGallery.allMediaSelected" />
                  </Text>
                </div>
              )}
            </div>
          </div>
        )}

        {/* List view */}
        {hasMedia && viewMode === "list" && !selectionMode && (
          <div className={styles.listContainer}>
            <SortableContext
              items={value.map((it) => it.id)}
              strategy={verticalListSortingStrategy}
            >
              {value.map((item, idx) => (
                <SortableListItem
                  key={item.id}
                  item={item}
                  index={idx}
                  isFeatured={hasFeatured && idx === 0}
                  featuredLabel={featuredLabel}
                  onSetFeatured={handleSetFeatured}
                  onDelete={handleDelete}
                  onPreview={handlePreview}
                  allowDelete={allowDelete}
                  allowSetFeatured={allowSetFeatured}
                  selectionMode={selectionMode}
                  selected={selectedIdSet.has(item.id)}
                  onSelectedChange={handleSelectedChange}
                  listMeta={renderListMeta?.(item, idx)}
                  customMenuItems={getItemMenuItems?.(item, idx)}
                  onEditItem={onEditItem}
                  editItemLabel={editItemLabel}
                />
              ))}
            </SortableContext>
          </div>
        )}

        <DragOverlay>
          {activeItem && viewMode === "list" ? (
            <ListItemPreview
              item={activeItem}
              isFeatured={hasFeatured && activeIndex === 0}
              featuredLabel={featuredLabel}
            />
          ) : null}
        </DragOverlay>
      </DndContext>

      {/* Built-in preview if no external handler */}
      {!externalOnPreview && (
        <MediaPreview
          items={value}
          visible={previewVisible}
          currentIndex={previewCurrent}
          onClose={() => setPreviewVisible(false)}
          onIndexChange={setPreviewCurrent}
        />
      )}
    </Section>
  );
};
