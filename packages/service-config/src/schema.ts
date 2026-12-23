import { ObservabilityConfigSchema } from "./observability.js";
import { z } from "zod";

// ═══════════════════════════════════════════════════════════════════
// HELPER SCHEMAS (for use in services, not for validation)
// ═══════════════════════════════════════════════════════════════════

export const DbConfigSchema = z.object({
  host: z.string(),
  port: z.number().int().positive(),
  user: z.string(),
  password: z.string(),
  database: z.string(),
  schema: z.string().nullable().optional(),
});

export const S3ConfigSchema = z.object({
  endpoint: z.string(),
  access_key: z.string(),
  secret_key: z.string(),
  bucket: z.string(),
  region: z.string().optional(),
  path_style: z.boolean().optional(),
});

export const CasdoorConfigSchema = z.object({
  endpoint: z.string(),
  client_id: z.string(),
  client_secret: z.string(),
  application_name: z.string(),
  organization_name: z.string(),
  certificate: z.string(),
  google_provider: z.string().optional(),
  oauth_redirect_uri: z.string().optional(),
});

export const WorkflowsConfigSchema = z
  .object({
    /** Resolved direct PostgreSQL connection for DBOS and Workflow Control. */
    dbos_database_url: z.string(),
    /**
     * Optional PgBouncer URL (transaction mode) for DBOS system queries; LISTEN, schema
     * preparation and session locks keep using `dbos_database_url`.
     */
    dbos_pooled_database_url: z.string().min(1).optional(),
    app_name: z.string().min(1),
    /** Deployment identity shared by API, workers and schedulers, independent of replica names. */
    instance_id: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_.-]{0,127}$/),
    execution_version: z.string().min(1),
    // A process that does not use the secret keeps its placeholder; bootstrap checks the value itself.
    admission_secret: z
      .string()
      .refine(
        (value) => value.length >= 32 || /^\$\{[^}]+\}$/.test(value),
        "Workflow admission secret must contain at least 32 characters",
      ),
    drain_timeout_ms: z.number().int().positive().default(30000),
    schema: z.string().optional(), // PostgreSQL schema for DBOS system tables (default: "dbos")
    system_database_pool_size: z.number().int().min(5).default(24),
    system_database_polling_concurrency: z.number().int().positive().default(8),
    max_concurrent_queue_dispatches: z.number().int().positive().default(8),
    queue_polling_batch_size: z.number().int().positive().default(1000),
    queue_polling_coalesce_ms: z.number().int().positive().default(50),
    client_database_pool_size: z.number().int().min(5).default(16),
    client_database_polling_concurrency: z.number().int().positive().default(4),
    advisory_lock_pool_size: z.number().int().positive().default(8),
    history_retention_seconds: z.number().int().positive().optional(),
    history_retention_batch_size: z.number().int().min(1).max(10000).optional(),
    workflow_control_database_pool_size: z.number().int().positive().default(10),
    queue_polling_interval_ms: z.record(z.string(), z.number().int().positive()).default({
      aggregate_mutations: 1000,
      background_operations: 1000,
      background_maintenance: 30000,
      bulk_operations: 5000,
      projection_updates: 5000,
      event_dispatch: 1000,
      event_delivery: 1000,
      event_handler_attempts: 1000,
    }),
  })
  .superRefine((workflows, ctx) => {
    if (workflows.system_database_polling_concurrency >= workflows.system_database_pool_size) {
      ctx.addIssue({
        code: "custom",
        message: "DBOS polling concurrency must leave system pool headroom",
      });
    }
    if (workflows.max_concurrent_queue_dispatches >= workflows.system_database_pool_size) {
      ctx.addIssue({
        code: "custom",
        message: "DBOS queue dispatch concurrency must leave system pool headroom",
      });
    }
    if (workflows.client_database_polling_concurrency >= workflows.client_database_pool_size) {
      ctx.addIssue({
        code: "custom",
        message: "DBOS client polling concurrency must leave client pool headroom",
      });
    }
  });

/** Main DB pool sizes per runtime process; defaults are set by DatabaseModule. */
export const DatabasePoolsConfigSchema = z
  .object({
    /** Shared business pool of the services. */
    pool_size: z.number().int().positive().optional(),
    /** Minimum connections of the shared business pool; at startup the pool is warmed up to it. */
    pool_min: z.number().int().nonnegative().optional(),
    /** DBOS transactional steps pool. */
    transaction_pool_size: z.number().int().positive().optional(),
  })
  .strict()
  .refine((pool) => (pool.pool_min ?? 0) <= (pool.pool_size ?? 10), {
    path: ["pool_min"],
    message: "Minimum database pool size must not exceed its maximum",
  });

export const PortsConfigSchema = z.record(z.string(), z.number().int().positive());

/** Admin and Ops share the IAM HTTP listener. */
export function resolveIamHttpPort(ports?: { iam_http?: number; admin_graphql?: number }) {
  const common = ports?.iam_http;
  const alias = ports?.admin_graphql;
  if (common !== undefined && alias !== undefined && common !== alias) {
    throw new Error("IAM ports.iam_http conflicts with deprecated ports.admin_graphql");
  }
  return common ?? alias;
}

export const SecretsConfigSchema = z.record(z.string(), z.string());

const HttpUrlSchema = z
  .string()
  .url()
  .refine(
    (value) => /^https?:$/.test(URL.parse(value)?.protocol ?? ""),
    "URL must use http or https",
  );

const ListenConfigSchema = z
  .object({
    host: z.string().min(1).default("0.0.0.0"),
    port: z.number().int().min(1).max(65535),
  })
  .strict();

/** Origin (`scheme://host[:port]`) without path, query and fragment. */
const OriginSchema = HttpUrlSchema.refine(
  (value) => URL.parse(value)?.origin === value,
  "Origin must be scheme://host[:port] without path or trailing slash",
);

/** Brand asset address: an absolute http(s) URL or a path from the admin panel origin root. */
const BrandAssetUrlSchema = z.union([
  HttpUrlSchema,
  z.string().regex(/^\/(?!\/)[^\s"'<>]*$/, "Asset path must start with a single /"),
]);

/**
 * Admin shell branding. The shell is built once, so the name, logo and theme tokens
 * are set here; without values the shell looks like the default Zaytra admin panel.
 */
export const AdminBrandingSchema = z
  .object({
    product_name: z.string().trim().min(1).max(64).default("Zaytra"),
    /** Full logo: sidebar, onboarding and workspace. */
    logo_url: BrandAssetUrlSchema.optional(),
    /** Mark for the collapsed sidebar; without it `logo_url` is used. */
    logo_mark_url: BrandAssetUrlSchema.optional(),
    favicon_url: BrandAssetUrlSchema.optional(),
    /**
     * Theme overrides on top of the shadcn/ui neutral theme: `color_primary` (`--primary`), `border_radius`
     * (radius of regular controls in px) and `font_family`.
     */
    theme: z
      .object({
        color_primary: z
          .string()
          .regex(/^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/, "Expected a hex color like #1677ff")
          .optional(),
        border_radius: z.number().int().min(0).max(24).optional(),
        font_family: z
          .string()
          .trim()
          .min(1)
          .max(256)
          .regex(/^[^;{}<>]*$/, "Font family must not contain ; { } < >")
          .optional(),
      })
      .strict()
      .prefault({}),
  })
  .strict();

export const AdminConfigSchema = z
  .object({
    enabled: z.boolean().default(false),
    server: ListenConfigSchema.prefault({ host: "0.0.0.0", port: 3000 }),
    ingress: ListenConfigSchema.prefault({ host: "0.0.0.0", port: 8080 }),
    graphql: z
      .object({
        public_path: z
          .string()
          .regex(/^\/[a-zA-Z0-9/_.-]*$/)
          .default("/graphql"),
        upstream_url: HttpUrlSchema,
      })
      .strict(),
    public_base_url: HttpUrlSchema.optional(),
    // Credentials are read only by the server-side admin-shell entry point.
    auth: z
      .object({
        internal_url: OriginSchema,
        issuer: HttpUrlSchema,
        client_id: z.literal("zaytra-admin"),
        resource: z.literal("urn:zaytra:admin"),
        client_ip_header: z.enum(["x-zaytra-client-ip", "x-forwarded-for"]).optional(),
      })
      .strict()
      .optional(),
    /**
     * The operator console. The same server serves it on its own public origin, whose hostname must
     * differ from the Admin hostname, with the `zaytra-ops` client of the `/auth/ops` issuer.
     */
    ops: z
      .object({
        public_base_url: HttpUrlSchema,
        issuer: HttpUrlSchema,
        client_id: z.literal("zaytra-ops").default("zaytra-ops"),
        resource: z.literal("urn:zaytra:ops").default("urn:zaytra:ops"),
      })
      .strict()
      .optional(),
    /**
     * Additional origins from which the shell loads extension remote modules (CDN). The admin panel's
     * own origin is always allowed.
     */
    asset_origins: z.array(OriginSchema).default([]),
    branding: AdminBrandingSchema.prefault({}),
  })
  .strict()
  .superRefine((admin, ctx) => {
    if (admin.enabled && admin.server.port === admin.ingress.port) {
      ctx.addIssue({
        code: "custom",
        message: "Admin server and ingress ports must be different",
      });
    }
  });

export const GatewayConfigSchema = z
  .object({
    admin: z
      .object({
        port: z.number().int().min(1).max(65535),
        access_resolver_url: HttpUrlSchema.optional(),
      })
      .passthrough(),
  })
  .passthrough();

export const RuntimeNameSchema = z
  .string()
  .trim()
  .min(1)
  .regex(
    /^[a-z][a-z0-9-]{0,62}$/,
    "Runtime name must start with a lowercase letter and contain only lowercase letters, digits, and hyphens",
  );

export const BrokerEndpointConfigSchema = z
  .object({
    base_url: z
      .string()
      .url()
      .refine((value) => {
        const protocol = new URL(value).protocol;
        return protocol === "http:" || protocol === "https:";
      }, "Broker base URL must use http or https")
      .transform((value) => new URL(value).toString().replace(/\/+$/, "")),
  })
  .strict();

export const RuntimeRoleSchema = z.enum(["api", "worker", "scheduler"]);
export const RuntimeConfigSchema = z
  .object({
    services: z.array(RuntimeNameSchema).min(1),
    roles: z.array(RuntimeRoleSchema).min(1),
    worker_groups: z.array(RuntimeNameSchema).min(1).optional(),
    broker: BrokerEndpointConfigSchema.optional(),
    health_host: z
      .string()
      .min(1)
      .regex(/^[^\s/$]+$/)
      .optional(),
    health_port: z.number().int().min(1).max(65535).default(8081),
    provenance: z.array(z.enum(["events", "apps"])).default([]),
    /** Overrides `workflows.system_database_pool_size` for this runtime's processes. */
    system_database_pool_size: z.number().int().min(5).optional(),
  })
  .strict()
  .superRefine((runtime, ctx) => {
    const issue = (message: string) => ctx.addIssue({ code: "custom", message });
    if (new Set(runtime.services).size !== runtime.services.length) {
      issue("Duplicate services");
    }
    if (new Set(runtime.roles).size !== runtime.roles.length) {
      issue("Duplicate roles");
    }
    if (runtime.roles.includes("api") !== Boolean(runtime.broker)) {
      issue("Only API runtimes must declare broker endpoint");
    }
    if (runtime.roles.includes("worker")) {
      if (
        runtime.worker_groups &&
        new Set(runtime.worker_groups).size !== runtime.worker_groups.length
      ) {
        issue("Duplicate worker groups");
      }
    } else if (runtime.worker_groups !== undefined) {
      issue("worker_groups requires worker role");
    }
    for (const service of runtime.provenance) {
      if (!runtime.services.includes(service)) {
        issue(`Provenance requires assignment of ${service}`);
      }
    }
  });

// ═══════════════════════════════════════════════════════════════════
// BASE SERVICE SCHEMA (like docker-compose service definition)
// ═══════════════════════════════════════════════════════════════════

export const BaseServiceSchema = z.object({
  broker_name: RuntimeNameSchema.optional(),
  runtime: z.never().optional(),
  // Service modules are taken from the platform manifest; the former package path key is rejected.
  package: z.never().optional(),
  ports: PortsConfigSchema.optional(),
  db: DbConfigSchema.optional(),
  s3: S3ConfigSchema.optional(),
  casdoor: CasdoorConfigSchema.optional(),
  workflows: WorkflowsConfigSchema.optional(),
  secrets: SecretsConfigSchema.optional(),
});

// Service config extends base with additional custom fields
export const ServiceConfigSchema = BaseServiceSchema.passthrough();

// ═══════════════════════════════════════════════════════════════════
// CONFIG SCHEMA
// ═══════════════════════════════════════════════════════════════════

export const CacheConfigSchema = z.object({
  mode: z.enum(["off", "on"]).default("off"),
  namespace: z.string().min(1).default("development"),
  upstash_url: z.string().optional(),
  upstash_token: z.string().optional(),
  request_timeout_ms: z.number().int().positive().default(150),
  default_ttl_seconds: z.number().positive().default(600),
  max_entry_bytes: z.number().int().positive().default(262144),
  /** The ceiling is set by `MAX_CACHE_DEPS` of the `@zaytra/cache` package; a larger value is clamped to it. */
  max_deps: z.number().int().min(1).default(256),
  clock_skew_ms: z.number().nonnegative().default(1000),
  breaker: z
    .object({
      failure_threshold: z.number().int().positive().default(5),
      open_ms: z.number().positive().default(5000),
    })
    .prefault({}),
  /** Tag versions in Postgres, the `cache.tag_changes` journal and the `LISTEN/NOTIFY` channel. */
  versions: z
    .object({
      /** Per-process pool for reading versions and signals. */
      pool_max: z.coerce.number().int().positive().default(1),
      notify_coalesce_ms: z.number().int().nonnegative().default(10),
      /** Safety-net journal read; the main delivery of edits is `NOTIFY`. */
      tick_ms: z.number().int().positive().default(15000),
      read_timeout_ms: z.number().int().positive().default(2000),
      /** More than two ticks plus the read timeout: without edits the channel must not be considered dead. */
      alive_ms: z.number().int().positive().default(32000),
      alive_max_age_ms: z.number().int().positive().default(60000),
      dead_lease_ms: z.number().int().nonnegative().default(5000),
      reset_after_ms: z.number().int().positive().default(60000),
      window_max_rows: z.number().int().positive().default(2000),
      retention_seconds: z.number().int().positive().default(900),
    })
    .prefault({}),
  version_lease_max_tags: z.number().int().positive().default(50000),
});
export type CacheConfig = z.infer<typeof CacheConfigSchema>;

export const EnvironmentSchema = z.enum(["development", "staging", "production"]);
export type Environment = z.infer<typeof EnvironmentSchema>;
export type DeploymentMode = "live" | "sandbox";

/** The only mode selection rule: everything except development works as live. */
export function deploymentMode(environment: string): DeploymentMode {
  return environment === "development" ? "sandbox" : "live";
}

export const ConfigSchema = z
  .object({
    cache: CacheConfigSchema.optional(),
    integrationAdmission: z
      .strictObject({
        maxConcurrentMutations: z.number().int().min(1).max(31),
      })
      .optional(),
    observability: ObservabilityConfigSchema,
    admin: AdminConfigSchema.optional(),
    gateway: GatewayConfigSchema.optional(),
    global: z
      .object({
        environment: EnvironmentSchema,
        log_level: z.enum(["debug", "info", "warn", "error"]),
        runtime: RuntimeNameSchema,
        instance: RuntimeNameSchema,
      })
      .passthrough(), // Allow additional properties
    shared: z.record(z.string(), z.unknown()).optional(),
    services: z.record(z.string(), ServiceConfigSchema),
    runtimes: z.record(RuntimeNameSchema, RuntimeConfigSchema),
    workflows: WorkflowsConfigSchema.optional(),
    database: DatabasePoolsConfigSchema.optional(),
  })
  .superRefine((config, ctx) => {
    const workflows = config.workflows;
    if (!workflows) {
      return;
    }
    for (const [name, runtime] of Object.entries(config.runtimes)) {
      const poolSize = runtime.system_database_pool_size;
      if (
        poolSize !== undefined &&
        (workflows.system_database_polling_concurrency >= poolSize ||
          workflows.max_concurrent_queue_dispatches >= poolSize)
      ) {
        ctx.addIssue({
          code: "custom",
          path: ["runtimes", name, "system_database_pool_size"],
          message: "DBOS polling and queue dispatch concurrency must leave system pool headroom",
        });
      }
    }
  });

// ═══════════════════════════════════════════════════════════════════
// TYPE EXPORTS
// ═══════════════════════════════════════════════════════════════════

export type Config = z.infer<typeof ConfigSchema>;
export type GlobalConfig = Config["global"] & Record<string, unknown>;
export type ServicesConfig = Config["services"];
export type ServiceName = string;

// Base service type with common fields
export type BaseService = z.infer<typeof BaseServiceSchema>;

// Service config extends base with additional custom fields
export type ServiceConfig = z.infer<typeof ServiceConfigSchema>;

export type DbConfig = z.infer<typeof DbConfigSchema>;
export type S3Config = z.infer<typeof S3ConfigSchema>;
export type CasdoorConfig = z.infer<typeof CasdoorConfigSchema>;
export type WorkflowsConfig = z.infer<typeof WorkflowsConfigSchema>;
export type DatabasePoolsConfig = z.infer<typeof DatabasePoolsConfigSchema>;
export type PortsConfig = z.infer<typeof PortsConfigSchema>;
export type SecretsConfig = z.infer<typeof SecretsConfigSchema>;
export type AdminConfig = z.infer<typeof AdminConfigSchema>;
export type AdminBrandingConfig = z.infer<typeof AdminBrandingSchema>;
export type GatewayConfig = z.infer<typeof GatewayConfigSchema>;
export type RuntimeName = z.infer<typeof RuntimeNameSchema>;
export type BrokerEndpointConfig = z.infer<typeof BrokerEndpointConfigSchema>;
export type RuntimeConfig = z.infer<typeof RuntimeConfigSchema>;
export type RuntimeRole = z.infer<typeof RuntimeRoleSchema>;
