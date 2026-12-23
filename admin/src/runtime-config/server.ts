/**
 * Reads the shell's runtime configuration on the server. Only for server components and instrumentation:
 * the module reads the file system via `@zaytra/service-config/admin-shell`, which validates
 * only `global.environment`, `admin` and `observability`, not the whole `zaytra.yml`. The package is taken from
 * the monorepo's `node_modules` in built form (`dist`, as for services): Turbopack does not resolve
 * `./x.js` to `./x.ts` sources with admin's `moduleResolution: bundler`, and the Next server bundle
 * embeds it entirely, so the standalone shell does not depend on the monorepo.
 *
 * The file is located by the common rule: `CONFIG_FILE` (absolute path) or `zaytra.yml` searched upward from `cwd`.
 * The Next standalone server does a `chdir` into its own directory inside `node_modules/zaytra`, so
 * the launcher passes an absolute `CONFIG_FILE`; without it, the upward search reaches the project root.
 */
import { getAdminShellConfig } from "@zaytra/service-config/admin-shell";
import type { AdminRuntimeConfig, AdminSentryConfig, AdminSurface } from "./types";

/** The Admin server route that forwards one Ops operation; it answers only on the Ops host. */
export const OPS_GRAPHQL_PATH = "/api/ops/graphql";

export function adminRuntimeVersion(): string {
  return process.env.ZAYTRA_VERSION?.trim() || "development";
}

export function loadAdminRuntimeConfig(surface: AdminSurface = "tenant"): AdminRuntimeConfig {
  const config = getAdminShellConfig();
  const admin = config.admin;
  const branding = admin?.branding;
  const environment = config.global.environment;
  const version = adminRuntimeVersion();
  const observability = config.observability?.enabled === true ? config.observability : undefined;
  const sentry = observability?.sentry?.enabled === true ? observability.sentry : undefined;
  return {
    surface,
    environment,
    version,
    graphql: {
      endpoint: surface === "ops" ? OPS_GRAPHQL_PATH : (admin?.graphql.public_path ?? "/graphql"),
    },
    // The `zaytra admin dev` dev origin is added only when `ZAYTRA_ADMIN_DEV=1`.
    assetOrigins:
      surface === "ops"
        ? []
        : [...new Set([...(admin?.asset_origins ?? []), ...config.devAssetOrigins])],
    sentry: sentry
      ? ({
          dsn: sentry.dsn,
          environment,
          release: version,
          sampleRate: sentry.errors?.enabled ? sentry.errors.sample_rate : 0,
          tracesSampleRate: sentry.traces?.enabled ? sentry.traces.sample_rate : 0,
          detail: observability!.detail,
          captureExpectedErrors: sentry.expected_errors,
        } satisfies AdminSentryConfig)
      : undefined,
    branding: {
      productName: branding?.product_name ?? "Zaytra",
      ...(branding?.logo_url ? { logoUrl: branding.logo_url } : {}),
      ...(branding?.logo_mark_url ? { logoMarkUrl: branding.logo_mark_url } : {}),
      ...(branding?.favicon_url ? { faviconUrl: branding.favicon_url } : {}),
      theme: {
        ...(branding?.theme.color_primary ? { colorPrimary: branding.theme.color_primary } : {}),
        ...(branding?.theme.border_radius !== undefined
          ? { borderRadius: branding.theme.border_radius }
          : {}),
        ...(branding?.theme.font_family ? { fontFamily: branding.theme.font_family } : {}),
      },
    },
  };
}
