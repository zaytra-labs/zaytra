import { maskCredentialText } from "./sentry-policy.js";

/**
 * Diagnostic detail for non-production environments.
 *
 * `redacted` keeps the allowlist projection used in production. `diagnostic` keeps messages,
 * structured fields, error messages, causes and full stacks, and masks only values whose key
 * or shape identifies a credential. It is never selected by environment name: the deploy
 * profile sets it explicitly and rejects it for production.
 */
export type ObservabilityDetail = "redacted" | "diagnostic";

const secretKey =
  /pass(word|wd|phrase)?$|secret|token|authori[sz]ation|cookie|api[-_]?key|private[-_]?key|credential|signature|ticket|otp|csrf|code[-_]?verifier|^dsn$|^cvv|^cvc|card[-_]?number|^pan$|^iban$/i;
const maxDepth = 6;
const maxString = 4096;
const maxMessage = 2048;
const maxArray = 50;
const maxKeys = 100;
const maxFrames = 50;
const maxCauses = 5;

/** Mask credentials before truncating a message or unwinding a diagnostic exception. */
export function maskSecrets(text: string): string {
  return maskCredentialText(text);
}
const truncate = (text: string, limit: number) =>
  text.length > limit ? `${text.slice(0, limit)}…[${text.length - limit} more]` : text;

export function diagnosticMessage(value: unknown): string | undefined {
  if (typeof value === "string") {
    return truncate(maskSecrets(value), maxMessage);
  }
  if (value instanceof Error) {
    return truncate(maskSecrets(value.message), maxMessage);
  }
  return undefined;
}

export function diagnosticError(value: unknown, depth = 0): Record<string, unknown> {
  if (!(value instanceof Error)) {
    if (value && typeof value === "object") {
      return { type: "NonError", value: diagnosticValue(value, depth + 1) };
    }
    return { type: "NonError", message: truncate(maskSecrets(String(value)), maxMessage) };
  }
  const error = value as Error & {
    code?: unknown;
    statusCode?: unknown;
    status?: unknown;
    extensions?: unknown;
    cause?: unknown;
    errors?: unknown;
    originalError?: unknown;
  };
  const result: Record<string, unknown> = {
    type: error.name || error.constructor?.name || "Error",
    message: truncate(maskSecrets(error.message ?? ""), maxMessage),
  };
  if (error.code !== undefined) {
    result.code = redactEntry("code", error.code, depth + 1);
  }
  const status = error.statusCode ?? error.status;
  if (typeof status === "number") {
    result.status_code = status;
  }
  if (error.extensions && typeof error.extensions === "object") {
    result.extensions = diagnosticValue(error.extensions, depth + 1);
  }
  if (error.stack) {
    result.stack = maskSecrets(
      error.stack
        .split("\n")
        .slice(0, maxFrames + 1)
        .join("\n"),
    );
  }
  // Remaining own properties often carry provider status, SQL state or response details.
  const skip = new Set([
    "name",
    "message",
    "stack",
    "code",
    "statusCode",
    "status",
    "extensions",
    "cause",
    "errors",
    "originalError",
  ]);
  const details: Record<string, unknown> = {};
  for (const key of Object.keys(error).slice(0, maxKeys)) {
    if (!skip.has(key)) {
      details[key] = redactEntry(key, (error as any)[key], depth + 1);
    }
  }
  if (Object.keys(details).length) {
    result.details = details;
  }
  if (depth < maxCauses) {
    const nested = error.originalError ?? error.cause;
    if (nested !== undefined && nested !== error) {
      result.cause = diagnosticError(nested, depth + 1);
    }
    if (Array.isArray(error.errors)) {
      result.errors = error.errors.slice(0, 10).map((item) => diagnosticError(item, depth + 1));
    }
  }
  return result;
}

function redactEntry(key: string, value: unknown, depth: number, seen?: WeakSet<object>) {
  // Keep symbolic error codes but omit OTPs and opaque authorization codes.
  const loginCode =
    key.toLowerCase() === "code" &&
    ((typeof value === "number" && Number.isInteger(value) && value >= 100000 && value <= 999999) ||
      (typeof value === "string" &&
        (/^\d{6}$/.test(value) ||
          (/^[\w.~-]{16,}$/.test(value) && !/^[A-Z][A-Z_0-9]*$/.test(value)))));
  return (secretKey.test(key) || loginCode) && value !== undefined && value !== null
    ? "[REDACTED]"
    : diagnosticValue(value, depth, seen);
}

export function diagnosticValue(
  value: unknown,
  depth = 0,
  seen: WeakSet<object> = new WeakSet(),
): unknown {
  if (value === null || value === undefined) {
    return value;
  }
  switch (typeof value) {
    case "string":
      return truncate(maskSecrets(value), maxString);
    case "number":
    case "boolean":
      return value;
    case "bigint":
      return value.toString();
    case "function":
    case "symbol":
      return undefined;
  }
  if (value instanceof Error) {
    return diagnosticError(value, depth);
  }
  if (value instanceof Date) {
    return Number.isNaN(value.getTime()) ? null : value.toISOString();
  }
  if (value instanceof URL) {
    return maskSecrets(value.toString());
  }
  if (Buffer.isBuffer(value) || ArrayBuffer.isView(value)) {
    return `[Binary ${(value as ArrayBufferView).byteLength} bytes]`;
  }
  const object = value as object;
  if (seen.has(object)) {
    return "[Circular]";
  }
  const summary = summarizeRuntimeObject(object);
  if (summary !== undefined) {
    return summary;
  }
  if (depth >= maxDepth) {
    return "[Truncated]";
  }
  seen.add(object);
  try {
    if (Array.isArray(object)) {
      const items = object.slice(0, maxArray).map((item) => diagnosticValue(item, depth + 1, seen));
      if (object.length > maxArray) {
        items.push(`[${object.length - maxArray} more]`);
      }
      return items;
    }
    if (object instanceof Map) {
      return diagnosticValue(Object.fromEntries([...object].slice(0, maxKeys)), depth, seen);
    }
    if (object instanceof Set) {
      return diagnosticValue([...object], depth, seen);
    }
    const result: Record<string, unknown> = {};
    for (const key of Object.keys(object).slice(0, maxKeys)) {
      result[key] = redactEntry(key, (object as any)[key], depth + 1, seen);
    }
    return result;
  } finally {
    seen.delete(object);
  }
}

/** HTTP/stream objects are huge and cyclic; keep only what identifies the exchange. */
function summarizeRuntimeObject(value: object): unknown {
  const candidate = value as {
    method?: unknown;
    url?: unknown;
    routeOptions?: { url?: unknown };
    statusCode?: unknown;
    on?: unknown;
    emit?: unknown;
    raw?: unknown;
  };
  if (typeof candidate.method === "string" && typeof candidate.url === "string") {
    return {
      method: candidate.method,
      url: maskSecrets(candidate.url.split(/[?#]/u, 1)[0]!),
      ...(typeof candidate.routeOptions?.url === "string"
        ? { route: maskSecrets(candidate.routeOptions.url.split(/[?#]/u, 1)[0]!) }
        : {}),
    };
  }
  if (typeof candidate.statusCode === "number" && (candidate.raw || candidate.on)) {
    return { status_code: candidate.statusCode };
  }
  if (typeof candidate.on === "function" && typeof candidate.emit === "function") {
    return `[${value.constructor?.name ?? "EventEmitter"}]`;
  }
  return undefined;
}

/** Structured log fields in diagnostic mode: every field survives except credentials. */
export function diagnosticLogFields(value: unknown): Record<string, unknown> {
  try {
    if (!value || typeof value !== "object") {
      return {};
    }
    const fields: Record<string, unknown> = {};
    for (const [key, entry] of Object.entries(value)) {
      if (entry === undefined) {
        continue;
      }
      if (key === "error" || key === "err") {
        fields.error = diagnosticError(entry);
      } else {
        fields[key] = redactEntry(key, entry, 1);
      }
    }
    return fields;
  } catch {
    return {};
  }
}
