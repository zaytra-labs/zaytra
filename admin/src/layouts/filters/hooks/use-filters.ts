"use client";

import { useCallback, useMemo, useRef, useState } from "react";
import type { IFilterSchema, IFilterValue, IResolvedFilter } from "../core/types";
import { removeFilterValue, resolveFilters } from "../core/filter-value";
import { findFilter } from "../core/find-filter";

const NO_FILTERS: IFilterValue[] = [];

export interface IUseFiltersOptions {
  /** Filter schema configuration */
  schema: IFilterSchema[];
  /** Initial filters; read once on mount and used in `reset`. */
  initialFilters?: IFilterValue[];
  /** Callback when filters change */
  onChange?: (filters: IFilterValue[]) => void;
}

export interface IUseFiltersReturn {
  /** Filters matched against the schema */
  filters: IResolvedFilter[];
  setFilters: (filters: IFilterValue[]) => void;
  addFilter: (filter: IFilterValue) => void;
  removeFilter: (id: string) => void;
  updateFilter: (id: string, updates: Partial<Omit<IFilterValue, "id">>) => void;
  /** Returns the initial filters */
  reset: () => void;
  /** Props for FilterWidget component */
  widgetProps: {
    options: IFilterSchema[];
    value: IFilterValue[];
    onChange: (filters: IFilterValue[]) => void;
  };
}

/**
 * Filter state for FilterWidget.
 *
 * @example
 * const { filters, widgetProps } = useFilters({ schema: productFilterSchema });
 * <FilterWidget {...widgetProps} />
 */
export function useFilters({
  schema,
  initialFilters = NO_FILTERS,
  onChange,
}: IUseFiltersOptions): IUseFiltersReturn {
  const initialRef = useRef(initialFilters);
  const [values, setValues] = useState<IFilterValue[]>(initialFilters);
  // The last written state: several consecutive calls see the previous call's result.
  const valuesRef = useRef(values);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  const update = useCallback((next: (current: IFilterValue[]) => IFilterValue[]) => {
    const result = next(valuesRef.current);
    if (result === valuesRef.current) {
      return;
    }
    valuesRef.current = result;
    setValues(result);
    onChangeRef.current?.(result);
  }, []);

  const setFilters = useCallback((filters: IFilterValue[]) => update(() => filters), [update]);
  const addFilter = useCallback(
    (filter: IFilterValue) => update((current) => [...current, filter]),
    [update],
  );
  const schemaRef = useRef(schema);
  schemaRef.current = schema;
  const removeFilter = useCallback(
    (id: string) =>
      update((current) =>
        removeFilterValue(
          current,
          id,
          (filter) => !!findFilter(filter.keyPath, schemaRef.current)?.fixed,
        ),
      ),
    [update],
  );
  const updateFilter = useCallback(
    (id: string, updates: Partial<Omit<IFilterValue, "id">>) =>
      update((current) =>
        current.map((filter) => (filter.id === id ? { ...filter, ...updates } : filter)),
      ),
    [update],
  );
  const reset = useCallback(() => update(() => initialRef.current), [update]);

  const filters = useMemo(() => resolveFilters(values, schema), [values, schema]);
  const widgetProps = useMemo(
    () => ({ options: schema, value: values, onChange: setFilters }),
    [schema, values, setFilters],
  );

  return { filters, setFilters, addFilter, removeFilter, updateFilter, reset, widgetProps };
}
