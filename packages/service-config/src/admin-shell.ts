/**
 * Admin shell configuration: only `global.environment`, `admin` and `observability`. The shell does not
 * validate the whole `zaytra.yml`: the `admin` swarm service has no env and secrets of the services (DB, S3, public
 * endpoint URLs), and the full schema would fail on unsubstituted `${VAR}` of sections that
 * the shell does not read. The subpath is internal: it is not part of the public `zaytra/config`.
 */
import { z, ZodError } from "zod";
import { adminDevAssetOrigins, isAdminDevMode } from "./admin-dev.js";
import { readConfigSource, resolveProjectRoot } from "./configLoader.js";
import { ObservabilityConfigSchema, observabilityConfigurationError } from "./observability.js";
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
