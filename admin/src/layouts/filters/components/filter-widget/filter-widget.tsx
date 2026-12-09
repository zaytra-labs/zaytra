"use client";

import { useCallback, useEffect, useId, useMemo, useReducer, useRef, useState } from "react";
import type { KeyboardEvent, MouseEvent, ReactNode } from "react";
import { Button, Divider, Input, Popover, Typography, theme } from "antd";
import type { InputRef, PopoverProps } from "antd";
import { LuSearch as SearchOutlined } from "react-icons/lu";
import { useIntl } from "react-intl";
import { formatAdminMessage } from "zaytra/admin";
import { AIButton } from "@/ui-kit/ai-button";
import type { FilterOperator, FilterScalar, IFilterSchema, IFilterValue } from "../../core/types";
import {
  createFilterValue,
  hasFilterLink,
  removeFilterValue,
  resolveFilters,
  toggleFilterLink,
} from "../../core/filter-value";
import {
  flattenFilterOptions,
  matchFilterOptions,
  type IFilterOptionMatch,
} from "../../core/filter-options";
import {
  filterBarReducer,
  getNextActiveIndex,
  getSearchPosition,
  initialFilterBarState,
} from "../../core/filter-bar-state";
import { FilterToken } from "./filter-token";
import { SearchToken } from "./search-token";
import { FilterPicker } from "./filter-picker";
import { FilterAutocomplete, type AutocompleteItem } from "./filter-autocomplete";
import { useScrollActiveOption } from "./use-scroll-active-option";
import { filterStopProps, handleFilterNavigationKey } from "./filter-navigation";
import { fieldRootStyle, useStyles } from "./styles";

export interface IFilterWidgetSearchProps {
  searchValue: string;
  onChangeSearchValue: (value: string) => void;
  /** Connective between the search and the previous filter. */
  searchLink?: "and" | "or";
  onChangeSearchLink?: (link: "and" | "or") => void;
  /** Position among the filters; null means after all filters. */
  searchPosition?: number | null;
  onChangeSearchPosition?: (position: number | null) => void;
}

export interface IFilterWidgetProps {
  /** Available filter schemas */
  options: IFilterSchema[];
  /** Current filter values */
  value: IFilterValue[];
  /** Callback when filters change */
  onChange: (value: IFilterValue[]) => void;
  /** Text search; without it only filters are available in autocomplete. */
  searchProps?: IFilterWidgetSearchProps;
  /**
   * AND/OR connectives between filters. Disabled for lists whose API does not support logical
   * operators: then all filters are combined with AND. Defaults to `false`; the consumer
   * enables connectives after wiring up expression handling.
   */
  logicalOperators?: boolean;
  /** The filter cannot be applied: a message id or ready-made error text. */
  error?: string | null;
}

/** The popup does not take focus from the input field: items are selected with virtual focus. */
const keepInputFocus = (event: MouseEvent) => event.preventDefault();

/** Element width; the filter picker popover matches the filter bar in width. */
function useElementWidth<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState<number>();
  useEffect(() => {
    const element = ref.current;
    if (!element) {
      return;
    }
    const observer = new ResizeObserver(([entry]) => setWidth(entry.borderBoxSize[0]?.inlineSize));
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return [ref, width] as const;
}

export const FilterWidget = ({
  options,
  value,
  onChange,
  searchProps,
  logicalOperators = false,
  error,
}: IFilterWidgetProps) => {
  const intl = useIntl();
  const { styles } = useStyles();
  const { token } = theme.useToken();
  const baseId = useId();
  const [state, dispatch] = useReducer(filterBarReducer, initialFilterBarState);
  const [localSearchLink, setLocalSearchLink] = useState<"and" | "or">("and");
  const inputRef = useRef<InputRef>(null);
  const [containerRef, containerWidth] = useElementWidth<HTMLDivElement>();
  const searchTokenRef = useRef<InputRef>(null);
  const tokenRefs = useRef(new Map<string, HTMLDivElement>());
  // Token handlers are stable and read current values via a ref.
  const latest = useRef({ value, onChange });
  latest.current = { value, onChange };

  const searchText = searchProps?.searchValue ?? "";
  const searchDisplay = state.searchDraft ?? searchText;
  const hasSearch = !!searchProps && (searchText !== "" || state.searchDraft !== null);
  const query = state.query.trim();
  const listId = `${baseId}-list`;
  const getOptionId = useCallback((index: number) => `${baseId}-option-${index}`, [baseId]);

  const filters = useMemo(() => resolveFilters(value, options), [value, options]);
  const pickerOptions = useMemo(
    () => flattenFilterOptions(options, intl.locale),
    [intl.locale, options],
  );
  const autocompleteItems = useMemo<AutocompleteItem[]>(
    () => [
      { kind: "search", text: state.query, disabled: !searchProps },
      ...matchFilterOptions(options, query, intl.locale).map((match) => ({
        kind: "filter" as const,
        match,
      })),
    ],
    [intl.locale, options, query, searchProps, state.query],
  );
  const isAutocomplete = query !== "";
  const enabledItems = isAutocomplete
    ? autocompleteItems.map((item) => item.kind === "filter" || !item.disabled)
    : pickerOptions.map(() => true);
  const canOpen = options.length > 0 || !!searchProps;
  // The list of all filters is shown until the user has added any filter or search;
  // after that, filters are added via autocomplete for the entered text.
  const hasItems = hasSearch || filters.some((filter) => !filter.schema.fixed);
  const canBrowse = canOpen && !hasItems;
  const pickerOpen = state.open && canBrowse && !isAutocomplete;
  const autocompleteOpen = state.open && isAutocomplete;
  const scrollToActive = useScrollActiveOption(
    getOptionId,
    state.activeIndex,
    pickerOpen || autocompleteOpen,
  );

  const focusInput = useCallback(() => inputRef.current?.focus(), []);
  /** The filter value was applied; focus moves after the control's dropdown closes. */
  const submitValue = useCallback(() => requestAnimationFrame(focusInput), [focusInput]);
  const openPopup = () => {
    if (canOpen) {
      dispatch({ type: "open" });
    }
  };

  const addFilter = (schema: IFilterSchema, keyPath: string[]) => {
    const filter = createFilterValue(schema, keyPath);
    dispatch({ type: "filterAdded", id: filter.id });
    onChange([...value, filter]);
  };

  /** A new text search replaces the previous one and goes after all current filters. */
  const applySearch = () => {
    if (!searchProps || !query) {
      return;
    }
    dispatch({ type: "searchApplied", afterId: value.at(-1)?.id ?? null });
    searchProps.onChangeSearchPosition?.(value.length);
    searchProps.onChangeSearchLink?.("and");
    setLocalSearchLink("and");
    searchProps.onChangeSearchValue(query);
  };

  const selectAutocompleteItem = (item: AutocompleteItem) => {
    if (item.kind === "search") {
      applySearch();
    } else {
      addFilter(item.match.schema, item.match.keyPath);
    }
  };

  const selectActive = () => {
    if (isAutocomplete) {
      const index = state.activeIndex >= 0 ? state.activeIndex : enabledItems.indexOf(true);
      const item = autocompleteItems[index];
      if (item && enabledItems[index]) {
        selectAutocompleteItem(item);
      }
      return;
    }
    const option = pickerOptions[state.activeIndex];
    if (option) {
      addFilter(option.schema, option.keyPath);
    }
  };

  const updateFilter = useCallback(
    (id: string, updates: { operator?: FilterOperator; value?: FilterScalar[] }) => {
      const { value: current, onChange: emit } = latest.current;
      emit(current.map((filter) => (filter.id === id ? { ...filter, ...updates } : filter)));
    },
    [],
  );

  /** The new filter takes the place of the previous one and keeps its connective. */
  const replaceFilter = useCallback((id: string, option: IFilterOptionMatch) => {
    const { value: current, onChange: emit } = latest.current;
    const next = createFilterValue(option.schema, option.keyPath);
    dispatch({ type: "filterReplaced", id, nextId: next.id });
    emit(
      current.map((filter) =>
        filter.id === id ? (filter.link ? { ...next, link: filter.link } : next) : filter,
      ),
    );
  }, []);

  const fixedIds = useMemo(
    () => new Set(filters.filter((filter) => filter.schema.fixed).map((filter) => filter.id)),
    [filters],
  );
  const isFixed = useCallback((filter: IFilterValue) => fixedIds.has(filter.id), [fixedIds]);

  const removeFilter = useCallback(
    (id: string) => {
      const { value: current, onChange: emit } = latest.current;
      const index = current.findIndex((filter) => filter.id === id);
      if (
        searchProps?.searchPosition !== undefined &&
        searchProps.searchPosition !== null &&
        index < searchProps.searchPosition
      ) {
        searchProps.onChangeSearchPosition?.(Math.max(0, searchProps.searchPosition - 1));
      }
      dispatch({ type: "filterRemoved", id, previousId: current[index - 1]?.id ?? null });
      emit(removeFilterValue(current, id, isFixed));
      focusInput();
    },
    [focusInput, isFixed, searchProps],
  );

  const toggleLink = (id: string) => {
    const { value: current, onChange: emit } = latest.current;
    emit(toggleFilterLink(current, id));
  };

  const setTokenRef = useCallback((id: string, element: HTMLDivElement | null) => {
    if (element) {
      tokenRefs.current.set(id, element);
    } else {
      tokenRefs.current.delete(id);
    }
  }, []);

  const removeSearch = () => {
    dispatch({ type: "searchRemoved" });
    searchProps?.onChangeSearchValue("");
    searchProps?.onChangeSearchLink?.("and");
    searchProps?.onChangeSearchPosition?.(null);
    setLocalSearchLink("and");
  };

  /** Applies the edited search with leading and trailing spaces removed. */
  const commitSearch = () => {
    const draft = state.searchDraft?.trim() ?? null;
    if (draft === null) {
      return;
    }
    if (draft === "") {
      removeSearch();
      return;
    }
    dispatch({ type: "searchDraftCommitted" });
    if (draft !== searchText) {
      searchProps?.onChangeSearchValue(draft);
    }
  };

  const searchPosition =
    searchProps?.searchPosition === undefined
      ? getSearchPosition(state.searchAnchor, filters)
      : searchProps.searchPosition === null
        ? filters.length
        : Math.min(searchProps.searchPosition, filters.length);
  const searchLink = searchProps?.searchLink ?? localSearchLink;
  const changeSearchLink = () => {
    const next = searchLink === "or" ? "and" : "or";
    searchProps?.onChangeSearchLink?.(next);
    setLocalSearchLink(next);
  };

  /** The element right before the input field: the last token or the search token. */
  const focusPreviousToken = () => {
    if (hasSearch && searchPosition === filters.length) {
      searchTokenRef.current?.focus();
      return;
    }
    const last = filters.at(-1);
    if (last) {
      tokenRefs.current.get(last.id)?.focus();
    }
  };

  const handleInputKeyDown = (event: KeyboardEvent<HTMLInputElement>) => {
    if (event.nativeEvent.isComposing) {
      return;
    }
    switch (event.key) {
      case "ArrowDown":
      case "ArrowUp": {
        event.preventDefault();
        if (!isAutocomplete && !canBrowse) {
          return;
        }
        const delta = event.key === "ArrowDown" ? 1 : -1;
        const current = state.open ? state.activeIndex : -1;
        scrollToActive();
        dispatch({ type: "setActive", index: getNextActiveIndex(current, delta, enabledItems) });
        return;
      }
      case "Enter":
        if (state.open && (isAutocomplete || state.activeIndex >= 0)) {
          event.preventDefault();
          selectActive();
        }
        return;
      case "Escape":
        if (state.open) {
          event.preventDefault();
          dispatch({ type: "close" });
        }
        return;
      case "Backspace":
        if (!state.query) {
          focusPreviousToken();
        }
    }
  };

  const renderLink = (index: number) => {
    const followsSearch = hasSearch && searchPosition === index && !isFixed(filters[index]);
    if (!logicalOperators || (!followsSearch && !hasFilterLink(filters, index, isFixed))) {
      return null;
    }
    const filter = filters[index];
    const isOr = filter.link === "or";
    const label = isOr ? "OR" : "AND";
    return (
      <Button
        key={`link-${filter.id}`}
        size="small"
        type="text"
        {...filterStopProps}
        className={styles.linkButton}
        data-testid="filter-link"
        data-link={isOr ? "or" : "and"}
        aria-label={intl.formatMessage(
          { id: "admin.core.filters.filterWidget.toggleLink" },
          { link: label },
        )}
        onMouseDown={keepInputFocus}
        onClick={() => toggleLink(filter.id)}
      >
        {label}
      </Button>
    );
  };

  const renderSearchLink = () => {
    if (
      !logicalOperators ||
      !hasSearch ||
      searchPosition === 0 ||
      !filters.slice(0, searchPosition).some((filter) => !isFixed(filter))
    ) {
      return null;
    }
    const label = searchLink === "or" ? "OR" : "AND";
    return (
      <Button
        size="small"
        type="text"
        {...filterStopProps}
        className={styles.linkButton}
        data-testid="filter-link"
        data-link={searchLink}
        aria-label={intl.formatMessage(
          { id: "admin.core.filters.filterWidget.toggleLink" },
          { link: label },
        )}
        onMouseDown={keepInputFocus}
        onClick={changeSearchLink}
      >
        {label}
      </Button>
    );
  };

  const renderToken = (index: number) => {
    const filter = filters[index];
    return [
      renderLink(index),
      <FilterToken
        key={filter.id}
        filter={filter}
        autoFocus={filter.id === state.autoFocusId}
        options={pickerOptions}
        onChange={updateFilter}
        onReplace={replaceFilter}
        onRemove={removeFilter}
        onSubmit={submitValue}
        tokenRef={setTokenRef}
      />,
    ];
  };

  // Popovers open and close together with input field focus, without their own triggers.
  const popupProps: Pick<PopoverProps, "trigger" | "placement" | "arrow"> = {
    trigger: [],
    placement: "bottomLeft",
    arrow: false,
  };
  const popupContainer = { padding: token.paddingXS };
  const popupContent = (content: ReactNode) => (
    <div onMouseDown={keepInputFocus}>
      {content}
      <Divider className={styles.footerDivider} />
      <div className={styles.footer}>
        <AIButton onClick={() => {}}>
          {intl.formatMessage({ id: "admin.core.filters.filterWidget.askAiToBuildQuery" })}
        </AIButton>
      </div>
    </div>
  );
  const activeDescendant =
    state.open && state.activeIndex >= 0 ? getOptionId(state.activeIndex) : undefined;

  return (
    <Popover
      {...popupProps}
      open={pickerOpen}
      styles={{ root: { width: containerWidth }, container: popupContainer }}
      content={popupContent(
        <FilterPicker
          listId={listId}
          getOptionId={getOptionId}
          options={pickerOptions}
          activeIndex={state.activeIndex}
          onActivate={(index) => dispatch({ type: "setActive", index })}
          onSelect={(option) => addFilter(option.schema, option.keyPath)}
        />,
      )}
    >
      <div
        ref={containerRef}
        className={styles.widgetContainer}
        data-invalid={error ? "true" : undefined}
        onKeyDown={(event) => {
          const root = containerRef.current;
          if (root && handleFilterNavigationKey(root, event.nativeEvent)) {
            event.preventDefault();
          }
        }}
        onMouseDown={(event) => {
          // A click on empty space in the container moves focus to the input field.
          if (event.target === event.currentTarget) {
            event.preventDefault();
            focusInput();
          }
        }}
      >
        <SearchOutlined className={styles.searchIcon} aria-hidden="true" />
        {filters.slice(0, searchPosition).map((_, index) => renderToken(index))}
        {renderSearchLink()}
        {hasSearch && (
          <SearchToken
            inputRef={searchTokenRef}
            text={searchDisplay}
            onEdit={(text) => dispatch({ type: "searchDraftChanged", text })}
            onCommit={commitSearch}
            onFocus={() => dispatch({ type: "close" })}
            onSubmit={focusInput}
          />
        )}
        {filters.slice(searchPosition).map((_, index) => renderToken(searchPosition + index))}
        <Popover
          {...popupProps}
          open={autocompleteOpen}
          classNames={{ root: styles.autocomplete }}
          styles={{ container: popupContainer }}
          content={popupContent(
            <FilterAutocomplete
              listId={listId}
              getOptionId={getOptionId}
              items={autocompleteItems}
              activeIndex={state.activeIndex}
              onActivate={(index) => dispatch({ type: "setActive", index })}
              onSelect={selectAutocompleteItem}
            />,
          )}
        >
          <Input
            ref={inputRef}
            role="combobox"
            aria-expanded={pickerOpen || autocompleteOpen}
            aria-controls={pickerOpen || autocompleteOpen ? listId : undefined}
            aria-activedescendant={activeDescendant}
            aria-autocomplete="list"
            aria-haspopup="listbox"
            className={styles.searchInput}
            styles={{ root: fieldRootStyle }}
            data-filter-query-input=""
            data-filter-stop=""
            data-testid="search-input"
            variant="borderless"
            placeholder={intl.formatMessage({ id: "admin.core.filters.filterWidget.search" })}
            value={state.query}
            onFocus={openPopup}
            onClick={openPopup}
            onBlur={() => dispatch({ type: "close" })}
            onChange={({ target }) => dispatch({ type: "setQuery", query: target.value })}
            onKeyDown={handleInputKeyDown}
          />
        </Popover>
        {error && (
          <Typography.Text type="danger" className={styles.error} data-testid="filter-error">
            {formatAdminMessage(intl, error)}
          </Typography.Text>
        )}
      </div>
    </Popover>
  );
};
