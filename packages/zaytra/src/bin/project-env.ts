import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import type { Environment } from "@zaytra/service-config";

/**
 * Loads the project's `.env` into the launcher environment, as bootstrap does with `dotenv/config`,
 * so the gateway and the admin shell see the same variables as the backend. Variables that are
 * already set win: deployments pass configuration through the environment, not a file.
 */
export function loadProjectEnv(
  directory: string = process.cwd(),
  environment: NodeJS.ProcessEnv = process.env,
): string[] {
  const file = join(directory, ".env");
  if (!existsSync(file)) {
    return [];
  }
  const loaded: string[] = [];
  for (const [name, value] of Object.entries(parseEnv(readFileSync(file, "utf8")))) {
    if (environment[name] === undefined) {
      environment[name] = value;
      loaded.push(name);
    }
  }
  return loaded;
}

const cookieNames = ["ADMIN_AUTH_ACTIVE_COOKIE_KID", "ADMIN_AUTH_COOKIE_KEYS"];
const opsCookieNames = ["OPS_AUTH_ACTIVE_COOKIE_KID", "OPS_AUTH_COOKIE_KEYS"];
// Only runtime settings used by the shell. In particular Sentry build credentials must stay out.
const adminEnvironment = new Set([
  "PATH",
  "HOME",
  "TMPDIR",
  "TZ",
  "LANG",
  "NODE_ENV",
  "NODE_EXTRA_CA_CERTS",
  "NEXT_TELEMETRY_DISABLED",
  "ADMIN_PUBLIC_BASE_URL",
  // zaytra.yml names the Ops origin with it; the shell must see the origin the ingress routes.
  "OPS_PUBLIC_BASE_URL",
  "ADMIN_AUTH_INTERNAL_URL",
  "IAM_PUBLIC_BASE_URL",
  "ZAYTRA_VERSION",
  "ZAYTRA_ENVIRONMENT",
  "ZAYTRA_ADMIN_DEV",
  "ZAYTRA_OBSERVABILITY_ENABLED",
  "ZAYTRA_OBSERVABILITY_DETAIL",
  "ZAYTRA_OBSERVABILITY_SHUTDOWN_TIMEOUT_MS",
  "ZAYTRA_METRICS_ENABLED",
  "ZAYTRA_LOGGING_ENABLED",
  "ZAYTRA_LOG_LEVEL",
  "SENTRY_DSN",
  "SENTRY_ENABLED",
  "SENTRY_ERRORS_ENABLED",
  "SENTRY_ERRORS_SAMPLE_RATE",
  "SENTRY_TRACES_ENABLED",
  "SENTRY_TRACES_SAMPLE_RATE",
  "SENTRY_EXPECTED_ERRORS_ENABLED",
  "OTEL_SERVICE_NAME",
]);

/** `others` are secrets of the other client that none of these cookie keys may equal. */
function validateCredentials(
  secret: string | undefined,
  kid: string | undefined,
  raw: string | undefined,
  others: readonly (string | undefined)[] = [],
) {
  const keys = JSON.parse(raw ?? "null");
  if (
    !secret ||
    !/^[A-Za-z0-9_-]{43,}$/.test(secret) ||
    !kid ||
    !keys ||
    typeof keys !== "object" ||
    Array.isArray(keys) ||
    !Object.hasOwn(keys, kid) ||
    Object.entries(keys).some(
      ([id, value]) =>
        !/^[A-Za-z0-9_-]{1,48}$/.test(id) ||
        typeof value !== "string" ||
        Buffer.from(value, "base64").length !== 32 ||
        Buffer.from(value, "base64").toString("base64") !== value ||
        [secret, ...others].some(
          (other) =>
            !!other && Buffer.from(value, "base64").equals(Buffer.from(other, "base64url")),
        ),
    )
  ) {
    throw new Error();
  }
}

const opsShellNames = ["OPS_AUTH_CLIENT_SECRET", "OPS_GATEWAY_TOKEN", ...opsCookieNames];

/**
 * Keep cookie material out of child processes that do not serve the Admin shell. With `ops`, the
 * shell also serves the operator console on its own host: it receives the Ops client secret, its
 * cookie keys and the token it presents to IAM, and never the Ops callback list.
 */
export function childEnvironment(
  name: string,
  directory: string,
  environment: NodeJS.ProcessEnv,
  deployment: Environment,
  options: { ops?: boolean } = {},
): NodeJS.ProcessEnv {
  const child = { ...environment };
  const opsShell = name === "admin" && options.ops === true;
  for (const key of opsCookieNames) {
    if (!opsShell) {
      delete child[key];
    }
  }
  if (name !== "backend") {
    if (!opsShell) {
      delete child.OPS_GATEWAY_TOKEN;
      delete child.OPS_AUTH_CLIENT_SECRET;
    }
    delete child.OPS_AUTH_CALLBACK_URLS;
  }
  if (name !== "admin") {
    for (const key of cookieNames) {
      delete child[key];
    }
    if (name !== "backend") {
      delete child.ADMIN_AUTH_CLIENT_SECRET;
    }
    return child;
  }
  // The standalone server needs neither database access nor service signing material.
  for (const field of Object.keys(child)) {
    if (
      !adminEnvironment.has(field) &&
      !/^ADMIN_(?:AUTH|GRAPHQL|ASSET)_/.test(field) &&
      !(opsShell && opsShellNames.includes(field))
    ) {
      delete child[field];
    }
  }
  const file = join(directory, ".env.admin");
  const local =
    deployment === "development" && existsSync(file) ? parseEnv(readFileSync(file, "utf8")) : {};
  const key = "ADMIN_AUTH_CLIENT_SECRET";
  for (const secret of opsShell ? [key, "OPS_AUTH_CLIENT_SECRET"] : [key]) {
    if (local[secret] && child[secret] && local[secret] !== child[secret]) {
      throw new Error("Admin OAuth configuration differs from the IAM bootstrap configuration");
    }
  }
  for (const field of [key, ...cookieNames, ...(opsShell ? opsShellNames : [])]) {
    child[field] ??= local[field];
  }
  try {
    validateCredentials(
      child.ADMIN_AUTH_CLIENT_SECRET,
      child.ADMIN_AUTH_ACTIVE_COOKIE_KID,
      child.ADMIN_AUTH_COOKIE_KEYS,
    );
  } catch {
    throw new Error("Invalid Admin client secret or cookie key configuration");
  }
  if (opsShell) {
    try {
      validateCredentials(
        child.OPS_AUTH_CLIENT_SECRET,
        child.OPS_AUTH_ACTIVE_COOKIE_KID,
        child.OPS_AUTH_COOKIE_KEYS,
        [child.ADMIN_AUTH_CLIENT_SECRET, child.OPS_GATEWAY_TOKEN],
      );
      // The Admin keys must not open Ops cookies or equal an Ops secret.
      validateCredentials(
        child.ADMIN_AUTH_CLIENT_SECRET,
        child.ADMIN_AUTH_ACTIVE_COOKIE_KID,
        child.ADMIN_AUTH_COOKIE_KEYS,
        [child.OPS_AUTH_CLIENT_SECRET, child.OPS_GATEWAY_TOKEN],
      );
      const adminKeys = Object.values(JSON.parse(child.ADMIN_AUTH_COOKIE_KEYS!) as object);
      const opsKeys = Object.values(JSON.parse(child.OPS_AUTH_COOKIE_KEYS!) as object);
      if (
        (child.OPS_GATEWAY_TOKEN?.length ?? 0) < 32 ||
        child.OPS_AUTH_CLIENT_SECRET === child.ADMIN_AUTH_CLIENT_SECRET ||
        child.OPS_GATEWAY_TOKEN === child.ADMIN_AUTH_CLIENT_SECRET ||
        child.OPS_GATEWAY_TOKEN === child.OPS_AUTH_CLIENT_SECRET ||
        opsKeys.some((key) => adminKeys.includes(key))
      ) {
        throw new Error();
      }
    } catch {
      throw new Error("Invalid Ops client secret, cookie key or gateway token configuration");
    }
  }
  return child;
}
