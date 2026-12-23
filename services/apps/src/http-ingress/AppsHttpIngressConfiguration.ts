import { KernelError } from "@zaytra/service-runtime";
import { z } from "zod";
import { getServiceConfig, isLive } from "@zaytra/service-config";
const positive = (value: number, max = 300_000) => z.number().int().min(1).max(max).default(value);
const limit = (max: number) =>
  z.object({ max: positive(max, 100_000), time_window_ms: positive(60_000) }).strict();
const schema = z
  .object({
    port: positive(10096, 65535),
    public_base_url: z.string().url().default("http://localhost:10096"),
    trusted_proxy_cidrs: z.array(z.string()).default([]),
    body_limit_bytes: positive(1048576, 16_777_216),
    // Form-encoded bodies are provider callbacks (for example data + signature); a route may lower it.
    form_body_limit_bytes: positive(16384, 1048576),
    form_max_fields: positive(32, 1000),
    max_header_bytes: positive(16384, 65_536),
    max_headers_count: positive(100, 1000),
    request_timeout_ms: positive(15000),
    headers_timeout_ms: positive(10000),
    handler_timeout_ms: positive(10000),
    connection_timeout_ms: positive(15000),
    keep_alive_timeout_ms: positive(5000),
    shutdown_timeout_ms: positive(15000),
    receiver_token_overlap_ms: positive(86400000, 604800000),
    receiver_callback_grace_ms: positive(86400000, 604800000),
    // Ceiling of a public URL lease (validUntil) an App may request. It bounds how long a rotated
    // receiver token stays accepted: retire_at <= now + max(overlap, lease + grace). The default
    // covers provider windows of hours to days; a longer provider window must be agreed before
    // raising it.
    max_public_url_lease_ms: positive(259200000, 2592000000),
    // per_ip bounds one client across all installations before any lookup. per_installation_client
    // is checked before the receiver token and installation lookup; per_route_client applies after
    // the installation is resolved, separately for provider callbacks and user launch pages. Every
    // bucket is keyed by the client, so no client can exhaust another client's budget.
    rate_limit: z
      .object({
        per_ip: limit(600).prefault({}),
        per_installation_client: limit(300).prefault({}),
        per_route_client: z
          .object({ callback: limit(300).prefault({}), launch: limit(60).prefault({}) })
          .strict()
          .prefault({}),
      })
      .strict()
      .refine(
        (value) =>
          value.per_installation_client.max / value.per_installation_client.time_window_ms <=
          value.per_ip.max / value.per_ip.time_window_ms,
      )
      .prefault({}),
  })
  .strict()
  .refine(
    (value) =>
      value.headers_timeout_ms <= value.request_timeout_ms &&
      value.handler_timeout_ms < value.shutdown_timeout_ms,
  );
export function appsHttpConfiguration() {
  const { service, global } = getServiceConfig("apps");
  const config = schema.parse(service.public_http ?? {});
  const value = process.env.APPS_PUBLIC_BASE_URL ?? config.public_base_url;
  const origin = new URL(value);
  if (
    origin.username ||
    origin.password ||
    origin.search ||
    origin.hash ||
    origin.pathname !== "/" ||
    !["http:", "https:"].includes(origin.protocol)
  ) {
    throw new KernelError("APP_HTTP_ORIGIN_INVALID", "APP_HTTP_ORIGIN_INVALID");
  }
  if (
    isLive(global) &&
    (!process.env.APPS_SECRET_MASTER_KEY ||
      !process.env.APPS_PUBLIC_BASE_URL ||
      origin.protocol !== "https:")
  ) {
    throw new KernelError(
      "APP_HTTP_LIVE_CONFIGURATION_REQUIRED",
      "APP_HTTP_LIVE_CONFIGURATION_REQUIRED",
    );
  }
  return { ...config, public_base_url: origin.origin };
}
