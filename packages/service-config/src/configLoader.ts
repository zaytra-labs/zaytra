import { ObservabilityConfigSchema, observabilityConfigurationError } from "./observability.js";
import fs from "fs";
import path from "path";
import { parseConfigYaml, PLACEHOLDER_PATTERN } from "./yaml.js";
import { ZodError } from "zod";
import { validateDeploymentMode } from "./deployment-mode.js";
import { ConfigSchema, type Config, type GlobalConfig, type ServiceConfig } from "./schema.js";

import { validateRuntimeTopology, runtimeHasRole } from "./runtime.js";

// Cached configuration
let cachedConfig: Config | null = null;

/**
 * Project configuration file. `CONFIG_FILE` (`zaytra.yml` by default) is an absolute path or a path
 * that is searched from `cwd` up the directory tree.
 */
export function resolveConfigPath(startDir: string = process.cwd()): string {
  const configFile = process.env.CONFIG_FILE || "zaytra.yml";
  if (path.isAbsolute(configFile)) {
    if (!fs.existsSync(configFile)) {
      throw new Error(`Configuration file not found: ${configFile}`);
    }
    return configFile;
  }
  for (let directory = path.resolve(startDir); ; directory = path.dirname(directory)) {
    const candidate = path.join(directory, configFile);
    if (fs.existsSync(candidate)) {
      return candidate;
    }
    if (path.dirname(directory) === directory) {
      break;
    }
  }
  throw new Error(`Configuration file ${configFile} not found in ${startDir} or its parents`);
}

/**
 * Project root: the directory with `package.json` closest to the configuration file, otherwise the directory of the
 * file itself. The rule is the same for an absolute and a relative `CONFIG_FILE`: `deploy/runtime/config.yaml`
 * and `/app/deploy/runtime/config.yaml` yield the root `/app`. `.zaytra/build` and the project assets
 * are looked up from the root.
 */
export function resolveProjectRoot(startDir: string = process.cwd()): string {
  const configPath = resolveConfigPath(startDir);
  for (let directory = path.dirname(configPath); ; directory = path.dirname(directory)) {
    if (fs.existsSync(path.join(directory, "package.json"))) {
      return directory;
    }
    if (path.dirname(directory) === directory) {
      return path.dirname(configPath);
    }
  }
}

/**
 * Substitute ${ENV_VAR} patterns with environment variable values
 */
function substituteEnvVars(obj: unknown): unknown {
  if (typeof obj === "string") {
    // Match ${ENV_VAR} pattern
    const envVarPattern = new RegExp(PLACEHOLDER_PATTERN.source, PLACEHOLDER_PATTERN.flags);
    let result = obj;
    let match;

    while ((match = envVarPattern.exec(obj)) !== null) {
      const expression = match[1];
      const delimiter = expression.indexOf(":-");
      const envVarName = delimiter < 0 ? expression : expression.slice(0, delimiter);
      const fallback = delimiter < 0 ? undefined : expression.slice(delimiter + 2);
      const provided = process.env[envVarName];
      const envValue = fallback !== undefined ? provided || fallback : provided;

      if (envValue !== undefined) {
        result = result.replace(match[0], envValue);
      }
      // If env var is not set, keep the placeholder (will fail validation if required)
    }

    return result;
  }

  if (Array.isArray(obj)) {
    return obj.map(substituteEnvVars);
  }

  if (obj !== null && typeof obj === "object") {
    const result: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(obj)) {
      result[key] = substituteEnvVars(value);
    }
    return result;
  }

  return obj;
}

/**
 * Contents of the configuration file after env substitution and `global` overrides from env, without
 * schema validation. The shared part of the full loader and the narrow admin shell configuration.
 */
export function readConfigSource(): unknown {
  const configPath = resolveConfigPath();
  const rawConfig = parseConfigYaml(fs.readFileSync(configPath, "utf8"));
  if (!rawConfig || typeof rawConfig !== "object") {
    throw new Error("Invalid configuration file format");
  }
  return applyGlobalOverrides(substituteEnvVars(rawConfig));
}

/**
 * Load and parse YAML configuration file with ENV substitution and Zod validation
 */
function loadYamlConfig(): Config {
  if (cachedConfig) {
    return cachedConfig;
  }

  try {
    const substitutedConfig = readConfigSource();

    // Do not attach union errors containing secrets to bootstrap diagnostics.
    const observability = ObservabilityConfigSchema.safeParse(
      (substitutedConfig as { observability?: unknown }).observability,
    );
    if (!observability.success) {
      throw observabilityConfigurationError(observability.error);
    }

    // Validate with Zod schema
    const validatedConfig = ConfigSchema.parse(substitutedConfig);

    validateRuntimeTopology(validatedConfig);
    validateDeploymentMode(validatedConfig);

    // Cache the validated config
    cachedConfig = validatedConfig;

    return validatedConfig;
  } catch (error) {
    if (error instanceof ZodError) {
      const issues = error.issues
        .map((issue) => `  - ${issue.path.join(".")}: ${issue.message}`)
        .join("\n");
      throw new Error(`Configuration validation failed:\n${issues}`, { cause: error });
    }
    if (error instanceof Error) {
      throw new Error(`Error loading zaytra.yml: ${error.message}`, { cause: error });
    }
    throw new Error("Unknown error loading configuration", { cause: error });
  }
}

function applyGlobalOverrides(config: unknown): unknown {
  const runtime = process.env.ZAYTRA_RUNTIME?.trim();
  const instance = process.env.ZAYTRA_INSTANCE?.trim();
  if (!runtime && !instance) {
    return config;
  }
  if (!config || typeof config !== "object" || Array.isArray(config)) {
    return config;
  }
  const root = config as Record<string, unknown>;
  if (!root.global || typeof root.global !== "object" || Array.isArray(root.global)) {
    return config;
  }
  return {
    ...root,
    global: {
      ...(root.global as Record<string, unknown>),
      ...(runtime ? { runtime } : {}),
      ...(instance ? { instance } : {}),
    },
  };
}

/**
 * Clear cached configuration (useful for testing)
 */
export function clearConfigCache(): void {
  cachedConfig = null;
}

/**
 * Get the full validated configuration
 */
export function getConfig(): Config {
  return loadYamlConfig();
}

/**
 * Get global configuration
 */
export function getGlobalConfig(): GlobalConfig {
  return loadYamlConfig().global;
}

/**
 * Load configuration for a specific service
 */
export function getServiceConfig(serviceName: string): {
  service: ServiceConfig;
  global: GlobalConfig;
} {
  const config = loadYamlConfig();
  const serviceConfig = config.services[serviceName];

  if (!serviceConfig) {
    throw new Error(`Configuration for service "${serviceName}" not found`);
  }

  return {
    service: serviceConfig,
    global: config.global,
  };
}

let stopping = false;
export function beginRuntimeShutdown(): void {
  stopping = true;
}

export function serviceHasRole(service: string, role: import("./schema.js").RuntimeRole): boolean {
  if (role === "scheduler" && process.env.ZAYTRA_RETAINED_EXECUTOR === "true") {
    return false;
  }
  return !stopping && runtimeHasRole(getConfig(), role, service);
}
