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

export interface AdminRuntimeConfig {
  environment: string;
  version: string;
  graphql: {
    /** Public GraphQL path in the admin ingress (`admin.graphql.public_path`). */
    endpoint: string;
  };
  /** Origins of extension remote modules besides the shell origin (`admin.asset_origins`). */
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
