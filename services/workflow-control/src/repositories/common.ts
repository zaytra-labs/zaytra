import { isDeepStrictEqual } from "node:util";

export type JsonValue = string | number | boolean | null | JsonValue[] | JsonObject;
export type JsonObject = { [key: string]: JsonValue };
export type ExecutorState = "CONNECTED" | "DISCONNECTED" | "DEAD" | "RETIRED";

export class RepositoryError extends Error {
  constructor(
    public readonly code:
      | "NOT_FOUND"
      | "INVALID_TRANSITION"
      | "RECOVERY_IN_PROGRESS"
      | "IDENTITY_CONFLICT"
      | "INVALID_INPUT"
      | "TRANSACTION_REQUIRED"
      | "EXECUTOR_RETIRED",
    message: string,
  ) {
    super(message);
    this.name = "WorkflowControlRepositoryError";
  }
}

export interface PageInput<TCursor = string> {
  after?: TCursor;
  limit?: number;
}
export interface Page<T, TCursor = string> {
  items: T[];
  hasNextPage: boolean;
  nextCursor: TCursor | null;
}
export function pageLimit(limit = 50): number {
  if (!Number.isInteger(limit) || limit < 1 || limit > 200) {
    throw new RepositoryError("INVALID_INPUT", "Page limit must be an integer between 1 and 200");
  }
  return limit;
}
export function page<T, C>(rows: T[], limit: number, cursor: (row: T) => C): Page<T, C> {
  const items = rows.slice(0, limit);
  const hasNextPage = rows.length > limit;
  return { items, hasNextPage, nextCursor: hasNextPage ? cursor(items[items.length - 1]) : null };
}

/** Comparison of JSON semantics, independent of object key order. */
export function sameJson(left: unknown, right: unknown): boolean {
  return isDeepStrictEqual(left, right);
}

export function requireObject(value: unknown): asserts value is JsonObject {
  const valid = (item: unknown): boolean => {
    if (item === null || typeof item === "string" || typeof item === "boolean") return true;
    if (typeof item === "number") return Number.isFinite(item);
    if (Array.isArray(item)) return item.every(valid);
    if (typeof item !== "object" || Object.getPrototypeOf(item) !== Object.prototype) return false;
    return Object.values(item).every(valid);
  };
  if (!value || Array.isArray(value) || typeof value !== "object" || !valid(value)) {
    throw new RepositoryError("INVALID_INPUT", "Expected a JSON object");
  }
}
