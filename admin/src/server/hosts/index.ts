import {
  getAdminAuthConfig,
  getAdminShellConfig,
  getOpsAuthConfig,
  sameHost,
  type AdminAuthConfig,
  type OpsAuthConfig,
} from "@zaytra/service-config/admin-shell";

export type HostSurface =
  { kind: "tenant"; config: AdminAuthConfig } | { kind: "ops"; config: OpsAuthConfig };

/**
 * One Next server answers on two public hosts. The Ops host is recognized by its configured host,
 * compared as `sameHost` does; every other request belongs to the tenant Admin, as before.
 */
export function surfaceForHost(
  host: string | null,
  tenant: () => AdminAuthConfig = getAdminAuthConfig,
  ops: (host: string | null) => OpsAuthConfig | null = (value) => opsConfigForHost(value),
): HostSurface {
  const operator = ops(host);
  return operator ? { kind: "ops", config: operator } : { kind: "tenant", config: tenant() };
}

/** Auth client for a request host. */
export function authConfigForHost(host: string | null): AdminAuthConfig {
  return surfaceForHost(host).config;
}

/**
 * The Ops console client when the request arrives on its host, otherwise `null`. The declared origin
 * is compared first, so a tenant request never depends on Ops credentials.
 */
export function opsConfigForHost(
  host: string | null,
  ops: () => OpsAuthConfig | null = getOpsAuthConfig,
  declared: () => string | undefined = () => getAdminShellConfig().admin?.ops?.public_base_url,
): OpsAuthConfig | null {
  const origin = host ? declared() : undefined;
  if (!origin || !sameHost(host, origin)) {
    return null;
  }
  return ops();
}
