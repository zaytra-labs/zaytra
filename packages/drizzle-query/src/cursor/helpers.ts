import { sha256 } from "./sha256.js";
import { getDescriptor, getOuterRef } from "../subquery.js";
import type { OrderDirection } from "../types.js";
import type { SeekValue, SortParam } from "./types.js";

// Re-export types for backwards compatibility
export type { SortParam } from "./types.js";

// ============ Base64URL Encoding ============

/**
 * Encodes a UTF-8 string to base64url (URL-safe, no padding).
 * Works in both Node.js and browser environments.
 */
export function base64UrlEncode(value: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(value, "utf-8").toString("base64url");
  }

  const runtime = globalThis as typeof globalThis & {
    btoa?: (input: string) => string;
  };
  if (typeof runtime.btoa !== "function") {
    throw new Error("Base64 encoding is not supported in this environment");
  }
  return runtime.btoa(value).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

/**
 * Decodes a base64url string to UTF-8.
 * Works in both Node.js and browser environments.
 */
export function base64UrlDecode(value: string): string {
  if (typeof Buffer !== "undefined") {
    return Buffer.from(value, "base64url").toString("utf-8");
  }

  const runtime = globalThis as typeof globalThis & {
    atob?: (input: string) => string;
  };
  if (typeof runtime.atob !== "function") {
    throw new Error("Base64 decoding is not supported in this environment");
  }

  // Restore standard base64: replace URL-safe chars, then add padding
  const padded = value
    .replace(/-/g, "+")
    .replace(/_/g, "/")
    .padEnd(value.length + ((4 - (value.length % 4)) % 4), "=");
  return runtime.atob(padded);
}

// ============ Types ============

export type BuildTieBreakerInput = {
  value: unknown;
  tieBreaker: string;
  sortParams: SortParam[];
  direction?: OrderDirection;
};

export function snakeToCamel(value: string): string {
  if (!value.includes("_")) {
    return value;
  }

  return value.toLowerCase().replace(/_+([a-z0-9])/g, (_, char: string) => char.toUpperCase());
}

export function cloneSortParams(params: SortParam[] | undefined | null): SortParam[] {
  if (!params || params.length === 0) {
    return [];
  }
  return params.map((param) => ({ ...param }));
}

export function tieBreakerOrder(sortParams: SortParam[]): OrderDirection {
  if (sortParams.length === 0) {
    return "desc";
  }
  const last = sortParams[sortParams.length - 1];
  return last.direction === "asc" ? "asc" : "desc";
}

export function invertOrder(direction: OrderDirection): OrderDirection {
  return direction === "asc" ? "desc" : "asc";
}

export function buildTieBreakerSeekValue(input: BuildTieBreakerInput): SeekValue {
  const direction = input.direction ?? tieBreakerOrder(input.sortParams);
  return {
    field: input.tieBreaker,
    value: input.value,
    direction,
  };
}

function normalizeValue(value: unknown, active = new Set<object>()): unknown {
  if (
    getDescriptor(value) ||
    getOuterRef(value) ||
    typeof value === "function" ||
    typeof value === "symbol"
  ) {
    throw new Error(
      "Filters must contain serializable values; use the prepared where projection for subqueries",
    );
  }
  if (typeof value === "bigint") {
    return value.toString();
  }
  if (value instanceof Date) {
    return value.toISOString();
  }
  if (typeof value !== "object" || value === null) {
    return value;
  }
  if (active.has(value)) {
    throw new Error("Cyclic filters");
  }
  active.add(value);
  try {
    if (Array.isArray(value)) {
      return value.map((item) => normalizeValue(item, active));
    }
    return Object.fromEntries(
      Object.entries(value)
        .filter(([, item]) => item !== undefined)
        .sort(([a], [b]) => Number(a > b) - Number(a < b))
        .map(([key, item]) => [key, normalizeValue(item, active)]),
    );
  } finally {
    active.delete(value);
  }
}

export function hashFilters(filters: Record<string, unknown> | null | undefined): string {
  return sha256(JSON.stringify(normalizeValue(filters ?? {})));
}

/**
 * Get a value from a nested object using dot notation path.
 *
 * @example
 * ```ts
 * const row = { id: "1", section: { name: "Engineering" } };
 * getNestedValue(row, "id"); // "1"
 * getNestedValue(row, "section.name"); // "Engineering"
 * ```
 */
export function getNestedValue(obj: unknown, path: string): unknown {
  if (obj === null || obj === undefined) {
    return undefined;
  }

  if (typeof obj !== "object") {
    return undefined;
  }

  const record = obj as Record<string, unknown>;
  // Query results may expose aliased dotted fields as flat keys:
  // { "translation.value": "..." }.
  if (path in record) {
    return record[path];
  }

  const segments = path.split(".");
  let current: unknown = obj;

  for (const segment of segments) {
    if (current === null || current === undefined) {
      return undefined;
    }
    if (typeof current !== "object") {
      return undefined;
    }
    current = (current as Record<string, unknown>)[segment];
  }

  return current;
}
