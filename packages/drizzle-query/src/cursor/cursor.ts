import type { OrderDirection } from "../types.js";
import type { CursorParams } from "./types.js";
import { base64UrlEncode, base64UrlDecode } from "./helpers.js";

// Re-export types for backwards compatibility
export type { SeekValue, CursorParams } from "./types.js";

// ============ Errors ============

export class InvalidCursorError extends Error {
  constructor(
    message: string,
    public readonly cause?: unknown,
  ) {
    super(message);
    this.name = "InvalidCursorError";
    if (cause && typeof (this as Error & { cause?: unknown }).cause === "undefined") {
      (this as Error & { cause?: unknown }).cause = cause;
    }
  }
}

// ============ Validation ============

function isOrderDirection(value: string): value is OrderDirection {
  return value === "asc" || value === "desc";
}

export function validateCursorParams(
  params: CursorParams | null | undefined,
): asserts params is CursorParams {
  if (!params) {
    throw new InvalidCursorError("Cursor params cannot be null");
  }
  if (!params.type?.trim()) {
    throw new InvalidCursorError("Cursor type cannot be empty");
  }
  if (typeof params.filtersHash !== "string") {
    throw new InvalidCursorError("Filters hash must be a string");
  }
  if (!Array.isArray(params.seek) || params.seek.length === 0) {
    throw new InvalidCursorError("Seek values cannot be empty");
  }

  params.seek.forEach((value, index) => {
    if (!value.field?.trim()) {
      throw new InvalidCursorError(`Field cannot be empty at index ${index}`);
    }
    if (
      !("value" in value) ||
      value.value === undefined ||
      (typeof value.value === "number" && !Number.isFinite(value.value))
    ) {
      throw new InvalidCursorError(`Invalid seek value at index ${index}`);
    }
    if (!isOrderDirection(value.direction)) {
      throw new InvalidCursorError(`Invalid direction '${value.direction}' at index ${index}`);
    }
  });
}

export function encode(params: CursorParams): string {
  validateCursorParams(params);
  const json = JSON.stringify(params);
  return base64UrlEncode(json);
}

export function decode(cursor: string): CursorParams {
  if (!cursor?.trim()) {
    throw new InvalidCursorError("Cursor string is empty");
  }

  let json: string;
  try {
    json = base64UrlDecode(cursor);
  } catch (error) {
    throw new InvalidCursorError("Failed to decode base64", error);
  }

  let params: CursorParams;
  try {
    params = JSON.parse(json) as CursorParams;
  } catch (error) {
    throw new InvalidCursorError("Failed to parse cursor JSON", error);
  }

  validateCursorParams(params);
  return params;
}
