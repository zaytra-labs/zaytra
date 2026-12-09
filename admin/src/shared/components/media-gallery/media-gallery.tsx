"use client";

import { formatAdminMessage } from "@/localization";

import { useCallback, useMemo, useState, CSSProperties, ReactNode } from "react";
import {
  Badge,
  Button,
  Typography,
  Tooltip,
  Dropdown,
  Flex,
  Space,
  theme,
  type MenuProps,
} from "antd";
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
import { EmptyState } from "zaytra/admin";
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
import { Section } from "zaytra/admin";
import { useUploadMediaModal } from "@/domains/media/modals";
import { MediaPreview } from "@/domains/media/components/media-preview";
import { useStyles } from "./styles";
import type { IMediaGalleryProps, ViewMode } from "./types";
import type { ApiFile } from "@/graphql/types";
import { useIntl, FormattedMessage } from "react-intl";

// ============================================================================
// Helpers
// ============================================================================

const formatFileSize = (bytes: number): string => {
  if (bytes === 0) {
    return "0 B";
  }
  const k = 1024;
  const sizes = ["B", "KB", "MB", "GB"];
  const i = Math.floor(Math.log(bytes) / Math.log(k));
  return parseFloat((bytes / Math.pow(k, i)).toFixed(1)) + " " + sizes[i];
};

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
  customMenuItems?: MenuProps["items"];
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
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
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
  const domainItems: MenuProps["items"] = [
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
  const actionItems: MenuProps["items"] = [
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
      className={cx(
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
        <div className={cx(styles.mediaActions, "media-actions")}>
          <Dropdown
            menu={{
              items: actionItems,
            }}
            trigger={["click"]}
          >
            <Button
              size="small"
              shape="circle"
              icon={<MoreOutlined />}
              aria-label={adminIntl.formatMessage(
                {
                  id: "admin.media.entityMediaGallery.actionsForValue0",
                },
                { value0: name },
              )}
              data-testid={`entity-media-actions-button-${item.id}`}
              onPointerDown={(e) => e.stopPropagation()}
              onClick={(e) => e.stopPropagation()}
            />
          </Dropdown>
        </div>
      )}

      <div className={styles.fileInfo}>
        {name} - {formatFileSize(getFileSize(item))}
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
  customMenuItems?: MenuProps["items"];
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
  const adminIntl = useIntl();
  const { styles, cx } = useStyles();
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
  const domainItems: MenuProps["items"] = [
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
      className={cx(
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
        <Typography.Text className={styles.listItemName}>{name}</Typography.Text>
        <div className={styles.listItemMeta}>
          <span>{formatFileSize(getFileSize(item))}</span>
          {ext && <span>{ext}</span>}
          {listMeta}
          {isFeatured && (
            <Typography.Text type="success" style={{ fontSize: 12 }}>
              <StarFilled style={{ marginRight: 4 }} />
              {featuredLabel}
            </Typography.Text>
          )}
        </div>
      </div>

      <div className={styles.listItemActions}>
        {domainItems.length > 0 && (
          <Dropdown menu={{ items: domainItems }} trigger={["click"]}>
            <Button
              size="small"
              type="text"
              icon={<MoreOutlined />}
              aria-label={editItemLabel}
              data-testid={`entity-media-actions-button-${item.id}`}
              onPointerDown={(event) => event.stopPropagation()}
              onClick={(event) => event.stopPropagation()}
            />
          </Dropdown>
        )}
        {onPreview && (
          <Tooltip
            title={adminIntl.formatMessage({
              id: "admin.media.entityMediaGallery.preview",
            })}
          >
            <Button
              size="small"
              type="text"
              icon={<EyeOutlined />}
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
            />
          </Tooltip>
        )}

        {allowSetFeatured && !isFeatured && !showAddButton && (
          <Tooltip
            title={adminIntl.formatMessage({
              id: "admin.media.entityMediaGallery.setAsFeatured",
            })}
          >
            <Button
              size="small"
              type="text"
              icon={<StarOutlined />}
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
            />
          </Tooltip>
        )}

        {showRemoveButton && (
          <Tooltip
            title={
              selectionMode
                ? adminIntl.formatMessage({
                    id: "admin.media.entityMediaGallery.remove",
                  })
                : adminIntl.formatMessage({
                    id: "admin.media.entityMediaGallery.delete",
                  })
            }
          >
            <Button
              size="small"
              type="text"
              icon={<DeleteOutlined />}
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
            />
          </Tooltip>
        )}

        {showAddButton && (
          <Tooltip
            title={adminIntl.formatMessage({
              id: "admin.media.entityMediaGallery.add",
            })}
          >
            <Button
              size="small"
              type="text"
              icon={<PlusOutlined />}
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
            />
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
  const { styles } = useStyles();
  const name = getFileName(item);
  const ext = getFileExt(item);

  return (
    <div
      className={styles.listItem}
      style={{
        boxShadow: "var(--ant-box-shadow-secondary)",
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
        <Typography.Text className={styles.listItemName}>{name}</Typography.Text>
        <div className={styles.listItemMeta}>
          <span>{formatFileSize(getFileSize(item))}</span>
          {ext && <span>{ext}</span>}
          {isFeatured && (
            <Typography.Text type="success" style={{ fontSize: 12 }}>
              <StarFilled style={{ marginRight: 4 }} />
              {featuredLabel}
            </Typography.Text>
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
  const { styles } = useStyles();
  const { token } = theme.useToken();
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
      <Flex justify="flex-end" align="center" gap={8} style={{ marginBottom: 12 }}>
        {canAddMedia && showUploadButtonInHeader ? (
          <Button size="small" icon={<UploadOutlined />} onClick={handleOpenUploadModal}>
            <FormattedMessage id="admin.media.entityMediaGallery.upload" />
          </Button>
        ) : null}
        {showViewSwitcher && (
          <Space.Compact size="small">
            <Button
              type={viewMode === "grid" ? "primary" : "default"}
              icon={<AppstoreOutlined />}
              aria-label={adminIntl.formatMessage({
                id: "admin.media.entityMediaGallery.gridView",
              })}
              data-testid="entity-media-grid-view-button"
              onClick={() => setViewMode("grid")}
            />
            <Button
              type={viewMode === "list" ? "primary" : "default"}
              icon={<UnorderedListOutlined />}
              aria-label={adminIntl.formatMessage({
                id: "admin.media.entityMediaGallery.listView",
              })}
              data-testid="entity-media-list-view-button"
              onClick={() => setViewMode("list")}
            />
          </Space.Compact>
        )}
      </Flex>
    );
  };

  return (
    <Section
      title={title}
      extra={title ? <Badge count={value.length} showZero color={token.colorPrimary} /> : undefined}
      actions={
        headerExtra || canAddMedia ? (
          <Flex align="center" gap={8}>
            {headerExtra}
            {canAddMedia && (
              <Tooltip title={addMediaLabel}>
                <Button
                  size="small"
                  icon={<PlusOutlined />}
                  aria-label={addMediaLabel}
                  onClick={handleOpenUploadModal}
                />
              </Tooltip>
            )}
          </Flex>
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
            <Flex align="center" justify="center" vertical>
              <UploadOutlined className={styles.draggerIcon} />
              <Typography.Text strong className={styles.draggerTitle}>
                <FormattedMessage id="admin.media.entityMediaGallery.uploadMedia" />
              </Typography.Text>
              <Typography.Text type="secondary">
                <FormattedMessage id="admin.media.entityMediaGallery.clickToUploadImagesOrVideos" />
              </Typography.Text>
            </Flex>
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
                    <Typography.Text className={styles.uploadText}>
                      <FormattedMessage id="admin.media.entityMediaGallery.upload" />
                    </Typography.Text>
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
              <Typography.Text type="secondary" className={styles.listSectionTitle}>
                <FormattedMessage id="admin.media.entityMediaGallery.active" />
              </Typography.Text>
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
                  <Typography.Text type="secondary">
                    <FormattedMessage id="admin.media.entityMediaGallery.noActiveMediaSelected" />
                  </Typography.Text>
                </div>
              )}
            </div>

            <div className={styles.listSection}>
              <Typography.Text type="secondary" className={styles.listSectionTitle}>
                <FormattedMessage id="admin.media.entityMediaGallery.available" />
              </Typography.Text>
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
                  <Typography.Text type="secondary">
                    <FormattedMessage id="admin.media.entityMediaGallery.allMediaSelected" />
                  </Typography.Text>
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
