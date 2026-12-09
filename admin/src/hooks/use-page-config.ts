// intlScope: "core"
"use client";

import { useState, useMemo, useCallback, useEffect, useRef, RefObject } from "react";
import { useSearchParams } from "next/navigation";
import type { AgGridReact } from "ag-grid-react";
import type { GridState, SortDirection as AgSortDirection } from "ag-grid-community";
import { buildFilterWhere, useFilters } from "@/layouts/filters";
import type {
  FilterExpressionError,
  FilterTransformer,
  IFilterSchema,
  IFilterValue,
  IResolvedFilter,
} from "@/layouts/filters";
import { SortDirection } from "@/graphql/types";
import { useGridState } from "./use-grid-state";
import { useGridSort, type SortModel } from "./use-grid-sort";
import {
  parsePageConfigUrl,
  serializeSort,
  type PageConfigUrlState,
  stringifyPageConfigUrl,
  writeUrlQuery,
} from "./page-config-url";

// Re-export for convenience
export { SortDirection } from "@/graphql/types";

// ============================================
// Types
// ============================================

/**
 * Generic GraphQL orderBy input
 */
export interface OrderByInput<TField extends string = string> {
  field: TField;
  direction: SortDirection;
}

/**
 * Sort field mapping - maps AG Grid column ID to GraphQL field
 */
export type SortFieldMapping<TField extends string = string> = Record<string, TField>;

const EMPTY_FILTER_TRANSFORMERS: Record<string, FilterTransformer> = {};

const FILTER_ERROR_MESSAGES: Record<FilterExpressionError["kind"], string> = {
  andGroups: "admin.core.filters.filterWidget.simplifyFilter",
  limit: "admin.core.filters.filterWidget.simplifyFilter",
  value: "admin.core.filters.filterWidget.invalidFilterValue",
  logical: "admin.core.filters.filterWidget.simplifyFilter",
};

// Sort is owned by the URL / sortModel, so AG Grid must not restore it from localStorage.
const GRID_STATE_EXCLUDED_KEYS = ["sort"] as const;

/**
 * Configuration for usePageConfig hook
 */
export interface UsePageConfigOptions<
  TData,
  TWhereInput extends object,
  TOrderField extends string,
> {
  /** Grid ref for programmatic control */
  gridRef: RefObject<AgGridReact<TData> | null>;

  /** Unique key for localStorage persistence */
  storageKey: string;

  /** Filter schema definition */
  filterSchema: IFilterSchema[];

  /** Map AG Grid column IDs to GraphQL order field enum values */
  sortFieldMapping: SortFieldMapping<TOrderField>;

  /** Default sort configuration */
  defaultSort?: SortModel[];

  /** Default page size */
  defaultPageSize?: number;

  /** Available page size options for selector */
  pageSizeOptions?: number[];

  /** Search field name for building where clause (e.g., 'originalName', 'name') */
  searchField?: string;

  /** Converters from filters to expression nodes by `payloadKey`; the rest are converted by schema type. */
  filterTransformers?: Record<string, FilterTransformer>;

  /**
   * The list API supports `_and`, `_or` and `_not`. Without this support, the AND/OR connectives are not shown and
   * all filters are combined with AND. Default: true.
   */
  logicalOperators?: boolean;

  /** Custom search condition builder */
  buildSearchCondition?: (search: string) => Partial<TWhereInput>;

  /**
   * Persist search, filters, sort and page size in the URL query (`q`, `f`, `sort`, `size`)
   * and restore them on load. Disable for embedded lists (modals, pickers). Default: true.
   */
  urlSync?: boolean;
}

/**
 * Pagination state for cursor-based pagination
 */
export interface PaginationState {
  first: number | undefined;
  last: number | undefined;
  after: string | null;
  before: string | null;
}

/**
 * Return type for usePageConfig hook
 */
export interface UsePageConfigReturn<TWhereInput extends object, TOrderField extends string> {
  // ---- State Values ----
  /** Current search value */
  searchValue: string;
  /** Current page size */
  pageSize: number;
  /** Available page size options */
  pageSizeOptions: number[];
  /** Current sort model */
  sortModel: SortModel[];
  /** Current filter values */
  filters: IResolvedFilter[];
  /** Current page index (0-based) */
  currentPage: number;

  // ---- GraphQL Variables ----
  /**
   * Converted GraphQL where input (filters + search combined). While the filters cannot be applied
   * (`filterError`), keeps the last valid value so that no request is sent for them.
   */
  where: TWhereInput | undefined;
  /** The filters cannot be applied: an invalid value or complexity limits exceeded. */
  filterError: FilterExpressionError | null;
  /**
   * The list query must not be sent: the filters have errors and there has been no valid condition yet
   * (for example, invalid filters from the URL when the page is opened). Passed to the query's `skip`.
   */
  skipQuery: boolean;
  /** Converted GraphQL orderBy input */
  orderBy: OrderByInput<TOrderField>[] | undefined;
  /** Items count for forward pagination (undefined when going backward) */
  first: number | undefined;
  /** Items count for backward pagination (undefined when going forward) */
  last: number | undefined;
  /** Cursor for forward pagination */
  after: string | null;
  /** Cursor for backward pagination */
  before: string | null;

  // ---- Setters ----
  /** Set search value */
  setSearchValue: (value: string) => void;
  /** Set page size */
  setPageSize: (size: number) => void;
  /** Set sort model */
  setSortModel: (model: SortModel[]) => void;
  /** Set filters */
  setFilters: (filters: IFilterValue[]) => void;
  /** Reset all state */
  reset: () => void;

  // ---- Pagination Methods ----
  /** Go to next page using end cursor */
  goToNextPage: (endCursor: string) => void;
  /** Go to previous page using start cursor */
  goToPrevPage: (startCursor: string) => void;
  /** Calculate range start (1-indexed) for display */
  getRangeStart: (itemCount: number) => number;
  /** Calculate range end for display */
  getRangeEnd: (itemCount: number) => number;

  // ---- Component Props ----
  /** Props to spread to FilterWidget */
  filterWidgetProps: {
    options: IFilterSchema[];
    value: IFilterValue[];
    onChange: (filters: IFilterValue[]) => void;
    logicalOperators: boolean;
    error: string | null;
    searchProps: {
      searchValue: string;
      onChangeSearchValue: (value: string) => void;
    };
  };

  /** Props related to grid state persistence */
  gridStateProps: {
    initialState: ReturnType<typeof useGridState>["initialState"];
    onStateUpdated: ReturnType<typeof useGridState>["onStateUpdated"];
  };

  /** Callback for AG Grid onSortChanged */
  onSortChanged: ReturnType<typeof useGridSort>["onSortChanged"];
}

// ============================================
// Helper Functions
// ============================================

/**
 * Convert AG Grid sort direction to GraphQL SortDirection
 */
function toGqlSortDirection(sort: AgSortDirection): SortDirection {
  return sort === "asc" ? SortDirection.Asc : SortDirection.Desc;
}

// ============================================
// Hook Implementation
// ============================================

/**
 * Universal hook for managing page configuration (filters, sorting, search, pagination)
 *
 * @example
 * ```tsx
 * const {
 *   where,
 *   orderBy,
 *   searchValue,
 *   pageSize,
 *   filterWidgetProps,
 *   gridStateProps,
 *   onSortChanged,
 * } = usePageConfig({
 *   gridRef,
 *   storageKey: "media-grid-state",
 *   filterSchema,
 *   sortFieldMapping: {
 *     originalName: FileOrderField.OriginalName,
 *     createdAt: FileOrderField.CreatedAt,
 *   },
 *   defaultSort: [{ colId: "createdAt", sort: "desc" }],
 *   searchField: "originalName",
 * });
 *
 * const { files } = useFiles({ where, orderBy, search: searchValue, first: pageSize });
 *
 * <FilterWidget {...filterWidgetProps} />
 * <AgGridReact {...gridStateProps} onSortChanged={onSortChanged} />
 * ```
 */
export function usePageConfig<TData, TWhereInput extends object, TOrderField extends string>(
  options: UsePageConfigOptions<TData, TWhereInput, TOrderField>,
): UsePageConfigReturn<TWhereInput, TOrderField> {
  const {
    gridRef,
    storageKey,
    filterSchema,
    sortFieldMapping,
    defaultSort = [],
    defaultPageSize = 20,
    pageSizeOptions = [10, 20, 50, 100],
    searchField,
    filterTransformers = EMPTY_FILTER_TRANSFORMERS,
    buildSearchCondition,
    urlSync = true,
    logicalOperators = true,
  } = options;

  // ---- Initial State from URL (read once) ----
  const searchParams = useSearchParams();
  const initialUrlState = useRef<PageConfigUrlState | null>(null);
  if (initialUrlState.current === null) {
    initialUrlState.current = urlSync
      ? parsePageConfigUrl(searchParams.toString(), {
          filterSchema,
          sortColIds: Object.keys(sortFieldMapping),
          pageSizeOptions,
        })
      : {
          search: "",
          searchLink: "and",
          searchPosition: null,
          pageSize: null,
          sort: null,
          filters: null,
        };
  }
  const initial = initialUrlState.current;
  const initialSort = useRef(initial.sort ?? defaultSort).current;

  // ---- Local State ----
  const [searchValue, setSearchValue] = useState(initial.search);
  const [searchLink, setSearchLink] = useState<"and" | "or">(initial.searchLink);
  const [searchPosition, setSearchPosition] = useState<number | null>(initial.searchPosition);
  const [pageSize, setPageSize] = useState(initial.pageSize ?? defaultPageSize);
  const [sortModel, setSortModel] = useState<SortModel[]>(initialSort);
  const [currentPage, setCurrentPage] = useState(0);
  const [cursor, setCursor] = useState<{ after: string | null; before: string | null }>({
    after: null,
    before: null,
  });

  // ---- Filters ----
  const { widgetProps, filters, setFilters } = useFilters({
    schema: filterSchema,
    initialFilters: initial.filters ?? undefined,
  });

  // Keep inputs responsive, but apply a burst of edits as one list request.
  const [appliedFilters, setAppliedFilters] = useState(() => ({
    searchValue,
    searchLink,
    searchPosition,
    filters,
  }));
  useEffect(() => {
    if (
      appliedFilters.searchValue === searchValue &&
      appliedFilters.searchLink === searchLink &&
      appliedFilters.searchPosition === searchPosition &&
      appliedFilters.filters === filters
    ) {
      return;
    }
    const timer = setTimeout(() => {
      setAppliedFilters({ searchValue, searchLink, searchPosition, filters });
    }, 300);
    return () => clearTimeout(timer);
  }, [searchValue, searchLink, searchPosition, filters, appliedFilters]);

  // ---- Grid State Persistence ----
  const { initialState: storedGridState, onStateUpdated } = useGridState({
    storageKey,
    excludeKeys: urlSync ? GRID_STATE_EXCLUDED_KEYS : undefined,
  });
  // The grid only reads initialState on mount; it must start with the same sort as the query.
  const initialState = useMemo<GridState | undefined>(() => {
    if (!initialSort.length) {
      return storedGridState;
    }
    return {
      ...storedGridState,
      sort: {
        sortModel: initialSort.flatMap(({ colId, sort }) => (sort ? [{ colId, sort }] : [])),
      },
    };
  }, [storedGridState, initialSort]);

  // ---- Sync State to URL ----
  const serializedDefaultSort = serializeSort(defaultSort);
  useEffect(() => {
    if (!urlSync) {
      return;
    }
    const sort = serializeSort(sortModel);
    const write = () =>
      writeUrlQuery(
        stringifyPageConfigUrl({
          search: searchValue,
          searchLink,
          searchPosition,
          pageSize: pageSize === defaultPageSize ? null : pageSize,
          sort: sort?.join(",") === serializedDefaultSort?.join(",") ? null : sort,
          filters,
        }),
      );
    // Debounce so typing in search does not rewrite the URL on every keystroke
    const timer = setTimeout(write, 300);
    return () => clearTimeout(timer);
  }, [
    urlSync,
    searchValue,
    searchLink,
    searchPosition,
    pageSize,
    sortModel,
    filters,
    defaultPageSize,
    serializedDefaultSort?.join(","),
  ]);

  // ---- Grid Sort ----
  const { onSortChanged } = useGridSort({
    gridRef,
    sortModel,
    onSortChange: setSortModel,
  });

  // ---- Convert Sort to GraphQL ----
  const orderBy = useMemo((): OrderByInput<TOrderField>[] | undefined => {
    if (sortModel.length === 0) {
      return undefined;
    }

    const result = sortModel
      .map((sort) => {
        const field = sortFieldMapping[sort.colId];
        if (!field) {
          return null;
        }
        return {
          field,
          direction: toGqlSortDirection(sort.sort),
        };
      })
      .filter((item): item is OrderByInput<TOrderField> => item !== null);

    return result.length > 0 ? result : undefined;
  }, [sortModel, sortFieldMapping]);

  // ---- Convert Filters to GraphQL ----
  const whereResult = useMemo(() => {
    const search = appliedFilters.searchValue.trim();
    const searchCondition = !search
      ? null
      : buildSearchCondition
        ? buildSearchCondition(search)
        : searchField
          ? ({ [searchField]: { _containsi: search } } as Partial<TWhereInput>)
          : null;
    return buildFilterWhere<TWhereInput>(appliedFilters.filters, {
      transformers: filterTransformers,
      searchCondition: searchCondition ?? undefined,
      searchPosition: appliedFilters.searchPosition ?? appliedFilters.filters.length,
      searchLink: appliedFilters.searchLink,
      logicalOperators,
    });
  }, [appliedFilters, searchField, buildSearchCondition, filterTransformers, logicalOperators]);
  // Filters that cannot be applied are not sent: the last valid condition remains, and
  // until the first valid condition the query is not executed.
  const lastValidWhere = useRef<{ where: TWhereInput | undefined } | null>(null);
  if (!whereResult.error) {
    lastValidWhere.current = { where: whereResult.where };
  }
  const where = whereResult.error ? lastValidWhere.current?.where : whereResult.where;
  const filterError = whereResult.error;
  const skipQuery = !!filterError && lastValidWhere.current === null;

  // ---- Reset Pagination on Parameter Changes ----
  const paginationParameters = useRef({ where, orderBy, pageSize });
  const paginationIsCurrent =
    paginationParameters.current.where === where &&
    paginationParameters.current.orderBy === orderBy &&
    paginationParameters.current.pageSize === pageSize;
  useEffect(() => {
    paginationParameters.current = { where, orderBy, pageSize };
    if (paginationIsCurrent) {
      return;
    }
    setCurrentPage(0);
    setCursor({ after: null, before: null });
  }, [where, orderBy, pageSize, paginationIsCurrent]);

  // Use the first page immediately when query parameters change. Waiting for the
  // effect above would request the old cursor with the new filters or page size.
  const activeCursor = paginationIsCurrent ? cursor : { after: null, before: null };
  const activePage = paginationIsCurrent ? currentPage : 0;

  // ---- Pagination Methods ----
  const goToNextPage = useCallback((endCursor: string) => {
    setCursor({ after: endCursor, before: null });
    setCurrentPage((p) => p + 1);
  }, []);

  const goToPrevPage = useCallback((startCursor: string) => {
    setCursor({ after: null, before: startCursor });
    setCurrentPage((p) => Math.max(0, p - 1));
  }, []);

  const getRangeStart = useCallback(
    (itemCount: number) => (itemCount > 0 ? activePage * pageSize + 1 : 0),
    [activePage, pageSize],
  );

  const getRangeEnd = useCallback(
    (itemCount: number) => activePage * pageSize + itemCount,
    [activePage, pageSize],
  );

  // ---- Reset All ----
  const reset = useCallback(() => {
    setSearchValue("");
    setSearchLink("and");
    setSearchPosition(null);
    setPageSize(defaultPageSize);
    setSortModel(defaultSort);
    setCurrentPage(0);
    setCursor({ after: null, before: null });
    setFilters([]);
  }, [defaultPageSize, defaultSort, setFilters]);

  // ---- Build Component Props ----
  const filterErrorMessage = filterError ? FILTER_ERROR_MESSAGES[filterError.kind] : null;
  const filterWidgetProps = useMemo(
    () => ({
      ...widgetProps,
      logicalOperators,
      error: filterErrorMessage,
      searchProps: {
        searchValue,
        onChangeSearchValue: setSearchValue,
        searchLink,
        onChangeSearchLink: setSearchLink,
        searchPosition,
        onChangeSearchPosition: setSearchPosition,
      },
    }),
    [widgetProps, logicalOperators, filterErrorMessage, searchValue, searchLink, searchPosition],
  );

  const gridStateProps = useMemo(
    () => ({
      initialState,
      onStateUpdated,
    }),
    [initialState, onStateUpdated],
  );

  return {
    // State
    searchValue,
    pageSize,
    pageSizeOptions,
    sortModel,
    filters,
    currentPage: activePage,

    // GraphQL variables
    where,
    filterError,
    skipQuery,
    orderBy,
    first: activeCursor.before ? undefined : pageSize,
    last: activeCursor.before ? pageSize : undefined,
    after: activeCursor.after,
    before: activeCursor.before,

    // Setters
    setSearchValue,
    setPageSize,
    setSortModel,
    setFilters,
    reset,

    // Pagination methods
    goToNextPage,
    goToPrevPage,
    getRangeStart,
    getRangeEnd,

    // Component props
    filterWidgetProps,
    gridStateProps,
    onSortChanged,
  };
}
