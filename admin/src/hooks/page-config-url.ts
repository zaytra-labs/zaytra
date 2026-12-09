import dayjs from "dayjs";
import qs from "qs";
import {
  FilterType,
  createFilterId,
  isRelativeDatePreset,
  isValuelessOperator,
} from "@/layouts/filters/core";
import type { FilterScalar, IFilterSchema, IFilterValue } from "@/layouts/filters/core";
import type { SortModel } from "./use-grid-sort";

/**
 * URL format:
 *   ?q=report&size=50&sort=-createdAt&sort=name
 *     &filter[0][key]=status&filter[0][op]=in&filter[0][v]=ACTIVE&filter[0][v]=INACTIVE
 *     &filter[1][key]=roles.id&filter[1][op]=in&filter[1][v]=admin&filter[1][link]=or
 * Filters keep their order; `key` is the schema key path joined with ".", `op` is the lowercase
 * operator, `link=or` connects a filter to the previous one with OR (AND is the default).
 */
export const PAGE_CONFIG_URL_PARAMS = {
  search: "q",
  searchLink: "qLink",
  searchPosition: "qPos",
  sort: "sort",
  pageSize: "size",
  filters: "filter",
} as const;

const NUMERIC_TYPES = new Set([FilterType.Number, FilterType.Integer]);

export interface PageConfigUrlState {
  search: string;
  searchLink: "and" | "or";
  searchPosition: number | null;
  pageSize: number | null;
  sort: SortModel[] | null;
  filters: IFilterValue[] | null;
}

export interface PageConfigUrlOptions {
  filterSchema: IFilterSchema[];
  sortColIds: string[];
  pageSizeOptions: number[];
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

// ---- Sort ----

/** `-colId` means descending. */
export function serializeSort(sortModel: SortModel[]): string[] | null {
  if (sortModel.length === 0) {
    return null;
  }
  return sortModel.map(({ colId, sort }) => (sort === "desc" ? `-${colId}` : colId));
}

function parseSort(raw: unknown, allowedColIds: string[]): SortModel[] | null {
  const parts = (Array.isArray(raw) ? raw : [raw]).filter(
    (part): part is string => typeof part === "string",
  );
  const result: SortModel[] = [];
  for (const part of parts) {
    const desc = part.startsWith("-");
    const colId = desc ? part.slice(1) : part;
    if (allowedColIds.includes(colId)) {
      result.push({ colId, sort: desc ? "desc" : "asc" });
    }
  }
  return result.length > 0 ? result : null;
}

// ---- Filters ----

function serializeValue(value: FilterScalar): string {
  return value === null ? "" : String(value);
}

function isEmptyValue(values: string[]): boolean {
  return values.every((value) => value === "");
}

interface SerializedFilter {
  key: string;
  op: string;
  v?: string[];
  link?: "or";
}

/** Ordered entries ready for qs; filters without a value (except valueless operators) are skipped. */
function serializeFilters(filters: IFilterValue[]): Record<string, SerializedFilter> | null {
  const entries = filters.flatMap((filter): SerializedFilter[] => {
    const values = filter.value.map(serializeValue);
    const valueless = isValuelessOperator(filter.operator);
    if (!valueless && isEmptyValue(values)) {
      return [];
    }
    return [
      {
        key: filter.keyPath.join("."),
        op: filter.operator.toLowerCase(),
        ...(valueless ? {} : { v: values }),
        ...(filter.link === "or" ? { link: "or" as const } : {}),
      },
    ];
  });
  // Object keyed by index: qs writes `filter[0][key]` and keeps `repeat` format for values.
  return entries.length > 0
    ? Object.fromEntries(entries.map((entry, index) => [index, entry]))
    : null;
}

function collectSchemaPaths(
  schema: IFilterSchema[],
  parentPath: string[] = [],
  into = new Map<string, { keyPath: string[]; schema: IFilterSchema }>(),
) {
  for (const item of schema) {
    const keyPath = [...parentPath, item.key];
    if (item.operators.length) {
      into.set(keyPath.join("."), { keyPath, schema: item });
    }
    if (item.children?.length) {
      collectSchemaPaths(item.children, keyPath, into);
    }
  }
  return into;
}

/** `undefined` means the value does not match the schema, and the filter is dropped. */
function reviveValue(schema: IFilterSchema, raw: string): FilterScalar | undefined {
  if (schema.type === FilterType.Date) {
    return isRelativeDatePreset(raw) || dayjs(raw).isValid() ? raw : undefined;
  }
  if (NUMERIC_TYPES.has(schema.type)) {
    const parsed = Number(raw);
    return raw !== "" && Number.isFinite(parsed) ? parsed : undefined;
  }
  if (schema.type === FilterType.Boolean) {
    return raw === "true";
  }
  if (schema.options?.length) {
    return schema.options.find((option) => String(option.value) === raw)?.value;
  }
  return raw;
}

function toStrings(raw: unknown): string[] {
  return (Array.isArray(raw) ? raw : raw === undefined ? [] : [raw]).filter(
    (item): item is string => typeof item === "string",
  );
}

/**
 * Restore filters from the parsed `filter` param in their original order. Entries that do not
 * match the schema are dropped, so a stale or hand-edited link never breaks the page.
 */
function parseFilters(raw: unknown, { filterSchema }: PageConfigUrlOptions): IFilterValue[] | null {
  // qs returns an array for small indexes and an object for large or sparse ones.
  const entries = Array.isArray(raw)
    ? raw
    : isRecord(raw)
      ? Object.entries(raw)
          .filter(([index]) => /^\d+$/.test(index))
          .sort(([a], [b]) => Number(a) - Number(b))
          .map(([, entry]) => entry)
      : null;
  if (!entries) {
    return null;
  }

  const schemaPaths = collectSchemaPaths(filterSchema);
  const result: IFilterValue[] = [];

  for (const entry of entries) {
    if (!isRecord(entry) || typeof entry.key !== "string" || typeof entry.op !== "string") {
      continue;
    }
    const schemaEntry = schemaPaths.get(entry.key);
    const operator = schemaEntry?.schema.operators.find((op) => op.toLowerCase() === entry.op);
    if (!schemaEntry || !operator) {
      continue;
    }
    const strings = toStrings(entry.v);
    const valueless = isValuelessOperator(operator);
    if (!valueless && (strings.length === 0 || isEmptyValue(strings))) {
      continue;
    }
    const revived = valueless ? [] : strings.map((item) => reviveValue(schemaEntry.schema, item));
    const value = revived.filter((item): item is FilterScalar => item !== undefined);
    if (value.length !== revived.length) {
      continue;
    }
    result.push({
      id: createFilterId(),
      keyPath: schemaEntry.keyPath,
      operator,
      value,
      ...(entry.link === "or" ? { link: "or" as const } : {}),
    });
  }
  return result.length > 0 ? result : null;
}

// ---- Public API ----

export function parsePageConfigUrl(
  search: string,
  options: PageConfigUrlOptions,
): PageConfigUrlState {
  const query = qs.parse(search, { ignoreQueryPrefix: true });
  const rawSize = Number(query[PAGE_CONFIG_URL_PARAMS.pageSize]);
  const rawSearch = query[PAGE_CONFIG_URL_PARAMS.search];

  return {
    search: typeof rawSearch === "string" ? rawSearch : "",
    searchLink: query[PAGE_CONFIG_URL_PARAMS.searchLink] === "or" ? "or" : "and",
    searchPosition:
      typeof query[PAGE_CONFIG_URL_PARAMS.searchPosition] === "string" &&
      /^\d+$/.test(query[PAGE_CONFIG_URL_PARAMS.searchPosition] as string)
        ? Number(query[PAGE_CONFIG_URL_PARAMS.searchPosition])
        : null,
    pageSize: options.pageSizeOptions.includes(rawSize) ? rawSize : null,
    sort: parseSort(query[PAGE_CONFIG_URL_PARAMS.sort], options.sortColIds),
    filters: parseFilters(query[PAGE_CONFIG_URL_PARAMS.filters], options),
  };
}

export function stringifyPageConfigUrl(state: {
  search: string;
  searchLink?: "and" | "or";
  searchPosition?: number | null;
  pageSize: number | null;
  sort: string[] | null;
  filters: IFilterValue[];
}): string {
  return qs.stringify(
    {
      [PAGE_CONFIG_URL_PARAMS.search]: state.search.trim() || undefined,
      [PAGE_CONFIG_URL_PARAMS.searchLink]:
        state.search.trim() && state.searchLink === "or" ? "or" : undefined,
      [PAGE_CONFIG_URL_PARAMS.searchPosition]:
        state.search.trim() &&
        state.searchPosition !== null &&
        state.searchPosition !== undefined &&
        state.searchPosition < state.filters.length
          ? state.searchPosition
          : undefined,
      [PAGE_CONFIG_URL_PARAMS.pageSize]: state.pageSize ?? undefined,
      [PAGE_CONFIG_URL_PARAMS.sort]: state.sort ?? undefined,
      [PAGE_CONFIG_URL_PARAMS.filters]: serializeFilters(state.filters) ?? undefined,
    },
    { arrayFormat: "repeat", encodeValuesOnly: true },
  );
}

const MANAGED_PARAMS = new Set<string>(Object.values(PAGE_CONFIG_URL_PARAMS));

function isManagedKey(key: string): boolean {
  return MANAGED_PARAMS.has(key.split("[")[0]);
}

/** Replace the page-config params in the current URL, preserving all unrelated params. */
export function writeUrlQuery(managedQuery: string): void {
  if (typeof window === "undefined") {
    return;
  }
  const url = new URL(window.location.href);
  const others = url.search
    .slice(1)
    .split("&")
    .filter((part) => {
      if (!part) {
        return false;
      }
      const key = new URLSearchParams(part).keys().next().value;
      return key !== undefined && !isManagedKey(key);
    });
  const parts = [...others, managedQuery].filter(Boolean);
  const next = new URL(url);
  next.search = parts.join("&");
  if (next.href !== url.href) {
    window.history.replaceState(window.history.state, "", next);
  }
}
