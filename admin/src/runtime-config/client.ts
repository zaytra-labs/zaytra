/**
 * Access to the shell's runtime configuration outside React: Sentry in `instrumentation-client.ts`, Apollo,
 * loading remote modules. In the browser the object is read from the root layout's inline JSON; during SSR it
 * is put in place beforehand by `AdminRuntimeConfigProvider`.
 */
import { ADMIN_RUNTIME_CONFIG_ELEMENT_ID, type AdminRuntimeConfig } from "./types";

let current: AdminRuntimeConfig | undefined;

export function primeAdminRuntimeConfig(config: AdminRuntimeConfig): void {
  current = config;
}

export function getAdminRuntimeConfig(): AdminRuntimeConfig {
  if (current) {
    return current;
  }
  if (typeof document !== "undefined") {
    const element = document.getElementById(ADMIN_RUNTIME_CONFIG_ELEMENT_ID);
    if (element?.textContent) {
      current = JSON.parse(element.textContent) as AdminRuntimeConfig;
      return current;
    }
  }
  throw new Error("Admin runtime config is not available: root layout did not render it");
}
