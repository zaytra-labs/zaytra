import { isLive } from "./helpers.js";
import type { Config } from "./schema.js";

/** Services that exist only for e2e and local debugging. */
export const SANDBOX_ONLY_SERVICES = ["test"] as const;

/** Variables that enable test and diagnostic modes. */
export const SANDBOX_ONLY_ENV_VARS = [
  "TEST_ACTION_PROXY_PORT",
  "IAM_E2E_PROVIDER_VALIDATION",
] as const;

/**
 * In live, forbids sandbox services and variables. Sandbox keys of specific Apps are checked by the Apps themselves.
 */
export function validateDeploymentMode(
  config: Config,
  env: Readonly<Record<string, string | undefined>> = process.env,
): void {
  if (!isLive(config.global)) {
    return;
  }

  const violations: string[] = [];
  for (const service of SANDBOX_ONLY_SERVICES) {
    if (config.services[service]) {
      violations.push(`services.${service}`);
    }
    for (const [runtime, definition] of Object.entries(config.runtimes)) {
      if (definition.services.includes(service)) {
        violations.push(`runtimes.${runtime}.services: ${service}`);
      }
    }
  }
  for (const variable of SANDBOX_ONLY_ENV_VARS) {
    if (env[variable] !== undefined && env[variable] !== "") {
      violations.push(`env ${variable}`);
    }
  }

  if (violations.length > 0) {
    throw new Error(
      `Sandbox-only configuration is forbidden in ${config.global.environment}:\n` +
        violations.map((violation) => `  - ${violation}`).join("\n"),
    );
  }
}
