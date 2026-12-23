/**
 * Browser-safe runtime configuration of the admin shell. The shell is built once, so
 * client values are not baked in at `next build`: the server reads `zaytra.yml` and env at startup, and
 * the root layout passes this object to the browser (inline JSON and React context).
 */

/** Sentry browser/server SDK parameters after validation by the `observability.sentry` schema. */
export interface AdminSentryConfig {
  dsn: string;
  environment: string;
  release: string;
  sampleRate: number;
  tracesSampleRate: number;
  detail: "redacted" | "diagnostic";
  captureExpectedErrors: boolean;
}

export interface AdminBranding {
  productName: string;
  logoUrl?: string;
  logoMarkUrl?: string;
  faviconUrl?: string;
  theme: {
    colorPrimary?: string;
    borderRadius?: number;
    fontFamily?: string;
  };
}

/**
 * Host surface of a document: the tenant Admin or the operator console. The server decides it by
 * the request host; the browser never chooses it.
 */
export type AdminSurface = "tenant" | "ops";

export interface AdminRuntimeConfig {
  surface: AdminSurface;
  environment: string;
  version: string;
  graphql: {
    /**
     * Public GraphQL path: `admin.graphql.public_path` on the tenant surface, the Ops GraphQL route
     * of this server on the operator console.
     */
    endpoint: string;
  };
  /**
   * Origins of extension remote modules besides the shell origin (`admin.asset_origins`). Empty on
   * the operator console, which loads only modules built into the shell.
   */
  assetOrigins: string[];
  /** Absent if Sentry is disabled in `observability`. */
  sentry?: AdminSentryConfig;
  branding: AdminBranding;
}

/** id of the `<script type="application/json">` element with the configuration in the shell HTML. */
export const ADMIN_RUNTIME_CONFIG_ELEMENT_ID = "zaytra-admin-runtime-config";

/** JSON for an inline `<script>`: `<`, `>` and `&` are escaped so the value cannot close the tag. */
export function serializeAdminRuntimeConfig(config: AdminRuntimeConfig): string {
  return JSON.stringify(config)
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e")
    .replace(/&/g, "\\u0026");
}
