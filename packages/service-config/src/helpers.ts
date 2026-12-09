import { deploymentMode, type DbConfig, type GlobalConfig, type S3Config } from "./schema.js";

/**
 * Build PostgreSQL connection URL from database configuration
 */
export function buildDbUrl(config: DbConfig): string {
  const { host, port, user, password, database, schema } = config;
  const hostname = host.includes(":") && !host.startsWith("[") ? `[${host}]` : host;
  const baseUrl = `postgresql://${encodeURIComponent(user)}:${encodeURIComponent(password)}@${hostname}:${port}/${encodeURIComponent(database)}`;

  if (schema) {
    return `${baseUrl}?schema=${encodeURIComponent(schema)}`;
  }

  return baseUrl;
}

/**
 * Check if environment is development
 */
export function isDevelopment(config: GlobalConfig): boolean {
  return config.environment === "development";
}

/**
 * Live: staging and production. Sandbox capabilities are forbidden, required secrets have no
 * development default values.
 */
export function isLive(config: { readonly environment: string }): boolean {
  return deploymentMode(config.environment) === "live";
}

/**
 * Sandbox: local development and e2e. Test Apps, simulators and development keys are allowed.
 */
export function isSandbox(config: { readonly environment: string }): boolean {
  return deploymentMode(config.environment) === "sandbox";
}

/**
 * Get S3-compatible storage configuration object
 */
export function buildS3Config(config: S3Config): {
  endpoint: string;
  credentials: {
    accessKeyId: string;
    secretAccessKey: string;
  };
  region: string;
  forcePathStyle: boolean;
  bucket: string;
} {
  return {
    endpoint: config.endpoint,
    credentials: {
      accessKeyId: config.access_key,
      secretAccessKey: config.secret_key,
    },
    region: config.region ?? "us-east-1",
    forcePathStyle: config.path_style ?? false,
    bucket: config.bucket,
  };
}
