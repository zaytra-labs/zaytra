/**
 * Admin shell configuration: only `global.environment`, `admin` and `observability`. The shell does not
 * validate the whole `zaytra.yml`: the `admin` swarm service has no env and secrets of the services (DB, S3, public
 * endpoint URLs), and the full schema would fail on unsubstituted `${VAR}` of sections that
 * the shell does not read. The subpath is internal: it is not part of the public `zaytra/config`.
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { parseEnv } from "node:util";
import { z, ZodError } from "zod";
import { adminDevAssetOrigins, isAdminDevMode, PROJECT_BUILD_DIR } from "./admin-dev.js";
import { readConfigSource, resolveProjectRoot } from "./configLoader.js";
import { ObservabilityConfigSchema, observabilityConfigurationError } from "./observability.js";
import { OPS_ROUTES_FILE } from "./ops-routes.js";
import { AdminConfigSchema, EnvironmentSchema } from "./schema.js";

const AdminShellConfigSchema = z.object({
  global: z.object({ environment: EnvironmentSchema }).passthrough(),
  admin: AdminConfigSchema.optional(),
  observability: ObservabilityConfigSchema,
});

export interface AdminShellConfig extends z.infer<typeof AdminShellConfigSchema> {
  /**
   * Origin of the `zaytra admin dev` dev server when `ZAYTRA_ADMIN_DEV=1`, otherwise empty. Read on
   * every call: `admin dev` may write the dev file after the shell starts.
   */
  readonly devAssetOrigins: readonly string[];
}

let cached: z.infer<typeof AdminShellConfigSchema> | undefined;

/** Private input for the Next server. Keep it separate from the shell's public projection. */
export interface AdminAuthConfig {
  origin: string;
  internalUrl: string;
  issuer: string;
  clientId: "zaytra-admin" | "zaytra-ops";
  resource: "urn:zaytra:admin" | "urn:zaytra:ops";
  clientSecret: string;
  activeKey: string;
  cookieKeys: ReadonlyMap<string, Uint8Array>;
  clientIpHeader?: "x-zaytra-client-ip" | "x-forwarded-for";
}

/** The operator console client. Only the Next server on the Ops host reads it. */
export interface OpsAuthConfig extends AdminAuthConfig {
  clientId: "zaytra-ops";
  resource: "urn:zaytra:ops";
  /** Authenticates the shell to IAM when it exchanges an operator token for a signed context. */
  gatewayToken: string;
  /** `ops-routes.json` written by `zaytra schema`: the owning service of every Ops root. */
  routesFile: string;
}

const secretPattern = /^[A-Za-z0-9_-]{43,}$/;

function secureUrl(environment: string, url: URL) {
  return (
    url.protocol === "https:" ||
    (environment === "development" &&
      url.protocol === "http:" &&
      ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname))
  );
}

/** A cookie key must differ from every secret it could be confused with. */
function parseCookieKeys(
  raw: string | undefined,
  activeKey: string | undefined,
  ...secrets: string[]
) {
  const entries = z
    .record(z.string().regex(/^[A-Za-z0-9_-]{1,48}$/), z.string())
    .parse(JSON.parse(raw ?? "null"));
  const cookieKeys = new Map<string, Uint8Array>();
  for (const [kid, encoded] of Object.entries(entries)) {
    const key = Buffer.from(encoded, "base64");
    if (
      key.length !== 32 ||
      key.toString("base64") !== encoded ||
      secrets.some((secret) => key.equals(Buffer.from(secret, "base64url")))
    ) {
      throw new Error();
    }
    cookieKeys.set(kid, key);
  }
  if (!activeKey || !cookieKeys.has(activeKey)) {
    throw new Error();
  }
  return cookieKeys;
}

const hostname = (origin: string) => new URL(origin).hostname.replace(/\.$/, "");

/**
 * Whether a request `Host` names the host of `origin`. Host names are compared without case and a
 * trailing dot, and a port equal to the default of the origin's scheme counts as absent, so
 * `OPS.EXAMPLE.COM.:443` names `https://ops.example.com`. A malformed host names nothing.
 */
export function sameHost(host: string | null | undefined, origin: string): boolean {
  if (!host) {
    return false;
  }
  const expected = new URL(origin);
  let actual: URL;
  try {
    actual = new URL(`${expected.protocol}//${host}`);
  } catch {
    return false;
  }
  return (
    actual.host !== "" &&
    actual.username === "" &&
    actual.pathname === "/" &&
    actual.search === "" &&
    actual.hash === "" &&
    actual.hostname.replace(/\.$/, "") === expected.hostname.replace(/\.$/, "") &&
    actual.port === expected.port
  );
}

export function parseAdminAuthConfig(
  shell: Pick<AdminShellConfig, "admin" | "global">,
  env: NodeJS.ProcessEnv,
): AdminAuthConfig {
  try {
    const auth = shell.admin?.auth;
    const origin = shell.admin?.public_base_url;
    const clientSecret = env.ADMIN_AUTH_CLIENT_SECRET;
    const activeKey = env.ADMIN_AUTH_ACTIVE_COOKIE_KID;
    const secure = (url: URL) => secureUrl(shell.global.environment, url);
    if (
      !auth ||
      !origin ||
      new URL(origin).origin !== origin ||
      !secure(new URL(origin)) ||
      new URL(auth.issuer).origin + "/auth/platform" !== auth.issuer ||
      !secure(new URL(auth.issuer)) ||
      !activeKey ||
      !clientSecret ||
      !secretPattern.test(clientSecret)
    ) {
      throw new Error();
    }
    const cookieKeys = parseCookieKeys(env.ADMIN_AUTH_COOKIE_KEYS, activeKey, clientSecret);
    return {
      origin,
      issuer: auth.issuer,
      internalUrl: auth.internal_url,
      clientId: auth.client_id,
      resource: auth.resource,
      clientSecret,
      activeKey,
      cookieKeys,
      clientIpHeader:
        auth.client_ip_header ??
        (env.ZAYTRA_ADMIN_INGRESS === "1" ? "x-zaytra-client-ip" : undefined),
    };
  } catch {
    throw new Error(
      "Invalid Admin origin, platform issuer, OAuth client or cookie key configuration",
    );
  }
}

/**
 * The Ops console shares the Admin server, IAM and client address policy, but nothing a browser on
 * the Admin host can use: its own hostname, issuer, client secret and cookie keys. Returns `null`
 * when the project does not declare `admin.ops`.
 */
export function parseOpsAuthConfig(
  shell: Pick<AdminShellConfig, "admin" | "global">,
  env: NodeJS.ProcessEnv,
  admin: AdminAuthConfig,
  projectRoot: string,
): OpsAuthConfig | null {
  const ops = shell.admin?.ops;
  if (!ops) {
    return null;
  }
  try {
    const origin = ops.public_base_url;
    const clientSecret = env.OPS_AUTH_CLIENT_SECRET;
    const activeKey = env.OPS_AUTH_ACTIVE_COOKIE_KID;
    const gatewayToken = env.OPS_GATEWAY_TOKEN;
    const secure = (url: URL) => secureUrl(shell.global.environment, url);
    if (
      new URL(origin).origin !== origin ||
      !secure(new URL(origin)) ||
      hostname(origin) === hostname(admin.origin) ||
      new URL(ops.issuer).origin + "/auth/ops" !== ops.issuer ||
      new URL(ops.issuer).origin !== new URL(admin.issuer).origin ||
      !clientSecret ||
      !secretPattern.test(clientSecret) ||
      clientSecret === admin.clientSecret ||
      !gatewayToken ||
      gatewayToken.length < 32 ||
      gatewayToken === clientSecret ||
      gatewayToken === admin.clientSecret
    ) {
      throw new Error();
    }
    const cookieKeys = parseCookieKeys(
      env.OPS_AUTH_COOKIE_KEYS,
      activeKey,
      clientSecret,
      admin.clientSecret,
      gatewayToken,
    );
    // No Admin key may open an Ops cookie, and no Ops secret may be an Admin key.
    const opsSecrets = [clientSecret, gatewayToken].map((secret) =>
      Buffer.from(secret, "base64url"),
    );
    for (const shared of admin.cookieKeys.values()) {
      const adminKey = Buffer.from(shared);
      if (
        opsSecrets.some((secret) => secret.equals(adminKey)) ||
        [...cookieKeys.values()].some((key) => Buffer.from(key).equals(adminKey))
      ) {
        throw new Error();
      }
    }
    return {
      origin,
      issuer: ops.issuer,
      internalUrl: admin.internalUrl,
      clientId: ops.client_id,
      resource: ops.resource,
      clientSecret,
      activeKey: activeKey!,
      cookieKeys,
      clientIpHeader: admin.clientIpHeader,
      gatewayToken,
      routesFile: join(projectRoot, PROJECT_BUILD_DIR, OPS_ROUTES_FILE),
    };
  } catch {
    throw new Error(
      "Invalid Ops origin, issuer, OAuth client, cookie key or gateway token configuration",
    );
  }
}

let authConfig: AdminAuthConfig | undefined;
let opsConfig: OpsAuthConfig | null | undefined;

/** Development may keep client credentials in `.env.admin`; deployments pass them in the environment. */
function shellEnvironment(shell: AdminShellConfig) {
  const file = join(resolveProjectRoot(), ".env.admin");
  const local =
    shell.global.environment === "development" && existsSync(file)
      ? parseEnv(readFileSync(file, "utf8"))
      : {};
  const clientKeys = shell.admin?.ops
    ? ["ADMIN_AUTH_CLIENT_SECRET", "OPS_AUTH_CLIENT_SECRET"]
    : ["ADMIN_AUTH_CLIENT_SECRET"];
  for (const clientKey of clientKeys) {
    if (local[clientKey] && process.env[clientKey] && local[clientKey] !== process.env[clientKey]) {
      throw new Error("Admin OAuth configuration differs from the IAM bootstrap configuration");
    }
  }
  return { ...local, ...process.env };
}

export function getAdminAuthConfig(): AdminAuthConfig {
  if (!authConfig) {
    const shell = getAdminShellConfig();
    authConfig = parseAdminAuthConfig(shell, shellEnvironment(shell));
  }
  return authConfig;
}

/** `null` when the project serves no operator console. */
export function getOpsAuthConfig(): OpsAuthConfig | null {
  if (opsConfig === undefined) {
    const shell = getAdminShellConfig();
    opsConfig = shell.admin?.ops
      ? parseOpsAuthConfig(
          shell,
          shellEnvironment(shell),
          getAdminAuthConfig(),
          resolveProjectRoot(),
        )
      : null;
  }
  return opsConfig;
}

export function getAdminShellConfig(): AdminShellConfig {
  cached ??= parseAdminShellConfig();
  return {
    ...cached,
    devAssetOrigins: isAdminDevMode() ? adminDevAssetOrigins(resolveProjectRoot()) : [],
  };
}

function parseAdminShellConfig(): z.infer<typeof AdminShellConfigSchema> {
  try {
    const source = readConfigSource() as Record<string, unknown>;
    // Observability errors without union details: they may contain secrets.
    const observability = ObservabilityConfigSchema.safeParse(source.observability);
    if (!observability.success) {
      throw observabilityConfigurationError(observability.error);
    }
    return AdminShellConfigSchema.parse(source);
  } catch (error) {
    if (error instanceof ZodError) {
      const issues = error.issues
        .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
        .join("\n");
      throw new Error(`Admin shell configuration validation failed:\n${issues}`, { cause: error });
    }
    throw new Error(
      `Error loading zaytra.yml for the admin shell: ${error instanceof Error ? error.message : String(error)}`,
      { cause: error },
    );
  }
}

export { OPS_ROUTES_FILE, OpsRoutesSchema, readOpsRoutes, type OpsRoutes } from "./ops-routes.js";
export {
  CONTENT_TYPES,
  cacheControlFor,
  isAdminModulePath,
  resolveAdminModuleFile,
} from "./admin-assets.js";
