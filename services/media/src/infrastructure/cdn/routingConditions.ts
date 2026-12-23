import { isBoundedObject, isUnsafeKey } from "../../kernel/userMetadata.js";
import type { CdnRoutingConditions } from "../../repositories/models/index.js";

export const RULE_JSON_LIMITS = { depth: 4, keys: 128, bytes: 32768 };

/** Normalizers of the list conditions. A value that stays invalid becomes an empty string. */
const LISTS: Record<string, (value: string) => string> = {
  mediaTypes: (value) => value.toUpperCase(),
  providers: (value) => value.toUpperCase(),
  extensions: (value) => value.toLowerCase().replace(/^\./, ""),
  countries: (value) => /^[A-Z]{2}$/.exec(value.toUpperCase())?.[0] ?? "",
  mimeTypes: (value) => /^[^\s/*]+\/(?:\*|[^\s/*]+)$/.exec(value.toLowerCase())?.[0] ?? "",
};
const SIZES = ["minSizeBytes", "maxSizeBytes"];

/** Canonical routing conditions, or null when they are invalid. */
export function normalizeConditions(input: unknown): CdnRoutingConditions | null {
  if (!isBoundedObject(input, isUnsafeKey, RULE_JSON_LIMITS)) {
    return null;
  }
  const conditions: CdnRoutingConditions = {};
  for (const [key, value] of Object.entries(input)) {
    if (SIZES.includes(key)) {
      if (!Number.isSafeInteger(value) || (value as number) < 0) {
        return null;
      }
      conditions[key] = value;
      continue;
    }
    if (!Object.hasOwn(LISTS, key) || !Array.isArray(value)) {
      return null;
    }
    const items = value.map((item) => (typeof item === "string" ? LISTS[key]!(item.trim()) : ""));
    if (items.includes("") || new Set(items).size !== items.length) {
      return null;
    }
    conditions[key] = items;
  }
  const { minSizeBytes = 0, maxSizeBytes = Infinity } = conditions;
  return minSizeBytes <= maxSizeBytes ? conditions : null;
}
