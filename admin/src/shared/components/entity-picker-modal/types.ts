import type { FilterTransformer } from "@/layouts/filters";
import type { ColDef } from "ag-grid-community";
import type { ComponentType, ReactNode } from "react";
import type { IFilterSchema, IResolvedFilter } from "@/layouts/filters/core/types";
import type { OrderByInput, SortFieldMapping } from "@/hooks";
import type { BadgeVariant } from "zaytra/admin";

/**
 * Base interface for pickable entities
 * All entities used in picker must implement this
 */
/** Entity types for which a picker config is registered; a new config is added here as well. */
export type PickerEntityType = "media";

export interface IPickableEntity {
  id: string;
  title: string;
  image?: string | null;
  status?: string;
}

/**
 * Pagination state for entity picker
 */
export interface IEntityPickerPagination {
  total: number;
  pageSize: number;
  hasNext: boolean;
  hasPrev: boolean;
  rangeStart?: number;
  rangeEnd?: number;
  startCursor?: string | null;
  endCursor?: string | null;
}

/**
 * Data provider hook return type
 */
export interface IEntityPickerDataResult<T extends IPickableEntity> {
  data: T[];
  isLoading: boolean;
  error: Error | null;
  pagination: IEntityPickerPagination;
  onNext?: () => void;
  onPrev?: () => void;
  onPageSizeChange?: (size: number) => void;
}

export interface IEntityPickerPageConfig<
  TWhereInput extends object = object,
  TOrderField extends string = string,
> {
  storageKey?: string;
  sortFieldMapping?: SortFieldMapping<TOrderField>;
  buildSearchCondition?: (search: string) => Partial<TWhereInput>;
  filterTransformers?: Record<string, FilterTransformer>;
  /** The list API supports `_and`, `_or` and `_not`; without this support, AND/OR connectives are hidden. */
  logicalOperators?: boolean;
  defaultPageSize?: number;
  pageSizeOptions?: number[];
}

/**
 * Configuration for a specific entity type
 */
export interface IEntityPickerConfig<
  T extends IPickableEntity,
  TWhereInput extends object = object,
  TOrderField extends string = string,
> {
  /** Unique entity type identifier */
  entityType: string;
  /** Translation message id for the entity name (singular). */
  entityName: string;
  /** Translation message id for the entity name (plural). */
  entityNamePlural: string;
  /** Filter schema for the entity */
  filterSchema: IFilterSchema[];
  /** Whether the search input should be shown */
  searchEnabled?: boolean;
  /** Column definitions for AG Grid. Static headerName values are translation message ids. */
  columns: ColDef<T>[];
  /** Optional shared page config for server-backed search/filter/sort/pagination */
  pageConfig?: IEntityPickerPageConfig<TWhereInput, TOrderField>;
  /** Data provider hook */
  useData: (options: {
    filters: IResolvedFilter[];
    search: string;
    pageSize: number;
    first?: number;
    after?: string | null;
    last?: number;
    before?: string | null;
    where?: object | null;
    orderBy?: OrderByInput<string>[] | null;
    excludeIds: string[];
    queryMeta?: unknown;
    /** Filters cannot be applied (invalid value or complexity limits): the list query must not be sent. */
    skip?: boolean;
  }) => IEntityPickerDataResult<T>;
  /** Get unique row ID */
  getRowId: (entity: T) => string;
  /** Optional action rendered in the picker header. */
  HeaderExtra?: ComponentType;
  /** Whether a row cannot be selected */
  isRowDisabled?: (entity: T) => boolean;
  /** Whether a preselected row must stay selected and cannot be changed */
  isRowSelectionLocked?: (entity: T) => boolean;
}

/**
 * Props for EntityPickerContent component (internal)
 */
export interface IEntityPickerContentProps<T extends IPickableEntity> {
  config: IEntityPickerConfig<T>;
  selectionMode: "single" | "multi";
  viewOnly?: boolean;
  initialSelection: string[];
  excludeIds: string[];
  maxSelection?: number;
  queryMeta?: unknown;
  onSelectionChange: (selectedIds: string[], selectedEntities: T[]) => void;
}

/**
 * Modal stack payload for entity picker
 */
export interface IEntityPickerPayload<T extends IPickableEntity = IPickableEntity> {
  entityType: string;
  title?: string;
  viewOnly?: boolean;
  selectionMode?: "single" | "multi";
  initialSelection?: string[];
  excludeIds?: string[];
  maxSelection?: number;
  allowEmptySelection?: boolean;
  queryMeta?: unknown;
  onConfirm: (entities: T[], ids: string[]) => void;
}

/**
 * Status configuration for StatusCellRenderer
 */
export interface IStatusConfig {
  label: ReactNode;
  variant: BadgeVariant;
}

export type StatusMap = Record<string, IStatusConfig>;
