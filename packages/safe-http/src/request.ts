import { request as httpRequest, type IncomingHttpHeaders, type RequestOptions } from "node:http";
import { request as httpsRequest } from "node:https";
import { classifyTransportError, SafeHttpError } from "./errors.js";
import type { SafeTarget } from "./policy.js";

export interface SafeRequestOptions {
  readonly method?: "GET" | "POST" | "PUT";
  readonly headers?: Readonly<Record<string, string>>;
  readonly body?: string | Buffer;
  /** Time to establish TCP and TLS. */
  readonly connectTimeoutMs?: number;
  /** Total time from start until the response body is read. */
  readonly timeoutMs?: number;
  /** Response bytes kept in memory; the rest is discarded and `truncated` is set. */
  readonly maxResponseBytes?: number;
}

export interface SafeResponse {
  readonly statusCode: number;
  readonly headers: IncomingHttpHeaders;
  readonly body: Buffer;
  readonly truncated: boolean;
  readonly durationMs: number;
}

/** `lookup` for node:http that always answers with the pinned address and never queries DNS. */
export function pinnedLookup(target: SafeTarget): NonNullable<RequestOptions["lookup"]> {
  return ((_hostname: string, options: { all?: boolean }, callback: Function) => {
    if (options.all) {
      callback(null, [{ address: target.pinnedIp, family: target.pinnedFamily }]);
      return;
    }
    callback(null, target.pinnedIp, target.pinnedFamily);
  }) as unknown as NonNullable<RequestOptions["lookup"]>;
}

/**
 * Sends one request to a pinned target. Redirects are returned as ordinary responses and never
 * followed; no cookies or ambient credentials are attached. Transport failures reject with a
 * classified `SafeHttpError`.
 */
export function safeRequest(
  target: SafeTarget,
  options: SafeRequestOptions = {},
): Promise<SafeResponse> {
  const startedAt = Date.now();
  const connectTimeoutMs = options.connectTimeoutMs ?? 5_000;
  const timeoutMs = options.timeoutMs ?? 10_000;
  const maxResponseBytes = options.maxResponseBytes ?? 4_096;
  const body = toBuffer(options.body);

  return new Promise<SafeResponse>((resolve, reject) => {
    let settled = false;
    const finish = (error: unknown, response?: SafeResponse) => {
      if (settled) {
        return;
      }
      settled = true;
      clearTimeout(totalTimer);
      clearTimeout(connectTimer);
      if (error) {
        reject(classifyTransportError(error));
      } else {
        resolve(response!);
      }
    };
    const send = target.url.protocol === "https:" ? httpsRequest : httpRequest;
    const request = send(
      target.url,
      {
        method: options.method ?? "GET",
        headers: {
          ...options.headers,
          ...(body ? { "content-length": String(body.length) } : {}),
        },
        lookup: pinnedLookup(target),
        agent: false,
        // SNI and certificate validation keep using the URL host name.
        servername: target.url.protocol === "https:" ? sniName(target.url) : undefined,
      },
      (response) => {
        clearTimeout(connectTimer);
        const chunks: Buffer[] = [];
        let kept = 0;
        let truncated = false;
        response.on("data", (chunk: Buffer) => {
          if (kept >= maxResponseBytes) {
            truncated = true;
            response.destroy();
            return;
          }
          const slice = chunk.subarray(0, maxResponseBytes - kept);
          if (slice.length < chunk.length) {
            truncated = true;
          }
          kept += slice.length;
          chunks.push(slice);
          if (truncated) {
            response.destroy();
          }
        });
        const complete = () =>
          finish(null, {
            statusCode: response.statusCode ?? 0,
            headers: response.headers,
            body: Buffer.concat(chunks),
            truncated,
            durationMs: Date.now() - startedAt,
          });
        response.on("end", complete);
        response.on("close", complete);
        response.on("error", (error) => (truncated ? complete() : finish(error)));
      },
    );
    const connectTimer = setTimeout(
      () => request.destroy(new SafeHttpError("TIMEOUT", "Connection timed out")),
      connectTimeoutMs,
    );
    const totalTimer = setTimeout(
      () => request.destroy(new SafeHttpError("TIMEOUT", "Request timed out")),
      timeoutMs,
    );
    request.on("socket", (socket) => {
      const connected = () => clearTimeout(connectTimer);
      socket.once(target.url.protocol === "https:" ? "secureConnect" : "connect", connected);
    });
    request.on("error", (error) => finish(error));
    if (body) {
      request.write(body);
    }
    request.end();
  });
}

function toBuffer(body: string | Buffer | undefined): Buffer | undefined {
  if (body === undefined || Buffer.isBuffer(body)) {
    return body;
  }
  return Buffer.from(body, "utf8");
}

function sniName(url: URL): string | undefined {
  const host = url.hostname;
  // SNI must not carry IP literals.
  return /^[\d.]+$/.test(host) || host.startsWith("[") ? undefined : host;
}
