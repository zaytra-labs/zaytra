/** One request, with a bounded body and a deadline covering both headers and body consumption. */
export async function appHttpRequest(
  url: string | URL,
  options: RequestInit & { timeoutMs: number; maxResponseBytes?: number },
): Promise<{ status: number; headers: Headers; body: string }> {
  const { timeoutMs, maxResponseBytes = 1_048_576, signal, ...request } = options;
  if (
    !Number.isSafeInteger(timeoutMs) ||
    timeoutMs <= 0 ||
    !Number.isSafeInteger(maxResponseBytes) ||
    maxResponseBytes <= 0
  ) {
    throw new TypeError("APP_HTTP_BUDGET_INVALID");
  }
  const controller = new AbortController();
  const abort = () => controller.abort(signal?.reason);
  if (signal?.aborted) {
    abort();
  }
  signal?.addEventListener("abort", abort, { once: true });
  const timer = setTimeout(() => controller.abort(new Error("APP_HTTP_TIMEOUT")), timeoutMs);
  const started = performance.now();
  let status: number | undefined;
  try {
    const response = await fetch(url, { ...request, redirect: "error", signal: controller.signal });
    status = response.status;
    const reader = response.body?.getReader();
    const chunks: Uint8Array[] = [];
    let length = 0;
    if (reader) {
      try {
        for (;;) {
          const { value, done } = await reader.read();
          if (done) {
            break;
          }
          length += value.byteLength;
          if (length > maxResponseBytes) {
            controller.abort();
            throw new Error("APP_HTTP_RESPONSE_TOO_LARGE");
          }
          chunks.push(value);
        }
      } finally {
        reader.releaseLock();
      }
    }
    const body = Buffer.concat(chunks).toString("utf8");
    if (response.status < 200 || response.status >= 300) {
      reportProviderFailure(url, request.method, started, response.status, body);
    }
    return { status: response.status, headers: response.headers, body };
  } catch (error) {
    reportProviderFailure(url, request.method, started, status, undefined, error);
    throw error;
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
  }
}

/**
 * App code has no host logger here, so failures go to stderr as one JSON line that the log
 * collector ingests like runtime logs. Logging never changes the request result.
 */
function reportProviderFailure(
  url: string | URL,
  method: string | undefined,
  started: number,
  status: number | undefined,
  body: string | undefined,
  error?: unknown,
): void {
  try {
    const target = new URL(url);
    console.warn(
      JSON.stringify({
        level: "warn",
        timestamp: new Date().toISOString(),
        message: "Provider request failed",
        provider: target.hostname,
        method: (method ?? "GET").toUpperCase(),
        status_code: status,
        duration_ms: Math.round(performance.now() - started),
        url: `${target.origin}${target.pathname}`,
        ...(body !== undefined ? { response_body: body.slice(0, 2000) } : {}),
        ...(error !== undefined ? { error: serializeError(error) } : {}),
      }),
    );
  } catch {
    /* A logging sink cannot change application results. */
  }
}

function serializeError(error: unknown, depth = 0): Record<string, unknown> {
  if (!(error instanceof Error)) {
    return { type: typeof error, message: String(error) };
  }
  return {
    type: error.name,
    message: error.message,
    ...(error.stack ? { stack: error.stack } : {}),
    ...(error.cause !== undefined && depth < 3
      ? { cause: serializeError(error.cause, depth + 1) }
      : {}),
  };
}
