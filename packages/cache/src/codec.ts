import type { CacheEntry } from "./types.js";
import superjson from "superjson";
function assertPlain(value: unknown, seen = new WeakSet<object>()): void {
  if (value === null || typeof value !== "object") {
    if (typeof value === "function" || typeof value === "symbol") {
      throw new Error("CACHE_UNSERIALIZABLE");
    }
    return;
  }
  if (seen.has(value)) {
    throw new Error("CACHE_CYCLIC_VALUE");
  }
  if (value instanceof Date) {
    return;
  }
  if (
    !Array.isArray(value) &&
    Object.getPrototypeOf(value) !== Object.prototype &&
    Object.getPrototypeOf(value) !== null
  ) {
    throw new Error("CACHE_NON_PLAIN_VALUE");
  }
  seen.add(value);
  for (const child of Object.values(value)) {
    assertPlain(child, seen);
  }
  seen.delete(value);
}
export function encode(value: unknown): string {
  assertPlain(value);
  return superjson.stringify(value);
}
export function decode<T>(value: string): T {
  return superjson.parse<T>(value);
}

export interface EncodedEntry {
  v: string;
  d: string;
  u: string;
}
export function encodeEntry(entry: CacheEntry): EncodedEntry {
  return { v: encode(entry.v), d: JSON.stringify(entry.d), u: String(entry.u) };
}
export function entryBytes(fields: EncodedEntry) {
  return Buffer.byteLength(fields.v) + Buffer.byteLength(fields.d) + Buffer.byteLength(fields.u);
}

/** Prepare a shared fill once, including concurrent readers and deferred L2 admission. */
export function prepareEntry(entry: CacheEntry, limit: number) {
  if (entry.complete) {
    try {
      const fields = encodeEntry(entry);
      const bytes = entryBytes(fields);
      if (bytes <= limit) {
        return { entry: structuredClone(entry), bytes, fields };
      }
      entry = { ...entry, complete: false, r: "too-large" };
    } catch {
      entry = { ...entry, complete: false, r: "unserializable" };
    }
  }
  return { entry, bytes: 0, fields: undefined };
}
