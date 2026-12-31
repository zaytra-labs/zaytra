import { z } from "zod";

export type Json = Record<string, any>;

export function assert(condition: unknown, message: string): asserts condition {
  if (!condition) {
    throw new Error(message);
  }
}
export const namePattern = /^[a-z][a-z0-9-]{0,35}$/;
const envKeyPattern = /^[A-Z][A-Z0-9_]*$/;
const secretVersion = z.string().regex(/^[a-z0-9][a-z0-9._-]{0,63}$/, "secret version: a-z0-9._-");

/**
 * Variables managed by the generator itself: their values are set by the stack, not by the profile.
 * A profile setting them would be silently ignored or partially applied, so it is rejected.
 */
export const reservedEnvironmentKeys = [
  "NODE_ENV",
  "CONFIG_FILE",
  "ZAYTRA_RUNTIME",
  "ZAYTRA_INSTANCE",
  "ZAYTRA_EXECUTOR_SLOT",
  "ZAYTRA_DEPLOY_SERVICE",
  "TUNNEL_POD_CIDR",
] as const;

/** Observability profile variables: set only with `observability.mode`. */
export const observabilityManagedKeys = [
  "ZAYTRA_OBSERVABILITY_ENABLED",
  "ZAYTRA_METRICS_ENABLED",
  "ZAYTRA_LOGGING_ENABLED",
  "ZAYTRA_LOG_LEVEL",
  "ZAYTRA_SENTRY_DSN_SECRET",
  "ZAYTRA_HEALTH_HOST",
  "ZAYTRA_ADMIN_HEALTH_PORT",
  "ZAYTRA_OBSERVABILITY_PORT",
  "SENTRY_ENABLED",
  "SENTRY_ERRORS_ENABLED",
  "SENTRY_TRACES_ENABLED",
  "SENTRY_ERRORS_SAMPLE_RATE",
  "SENTRY_TRACES_SAMPLE_RATE",
  "SENTRY_EXPECTED_ERRORS_ENABLED",
  "ZAYTRA_OBSERVABILITY_DETAIL",
] as const;

function isVersionedImageReference(value: string): boolean {
  if (/\s/.test(value) || value.includes("://")) {
    return false;
  }
  if (/^\S+@sha256:[a-f0-9]{64}$/.test(value)) {
    return true;
  }
  if (value.includes("@")) {
    return false;
  }
  const slash = value.lastIndexOf("/");
  const colon = value.lastIndexOf(":");
  if (colon <= slash) {
    return false;
  }
  const name = value.slice(0, colon);
  const tag = value.slice(colon + 1);
  return (
    /^[a-zA-Z0-9][a-zA-Z0-9._:/-]*$/.test(name) &&
    /^[a-zA-Z0-9_][a-zA-Z0-9_.-]{0,127}$/.test(tag) &&
    tag.toLowerCase() !== "latest"
  );
}

const image = z
  .string()
  .refine(
    isVersionedImageReference,
    "an explicit version tag or sha256 digest is required; latest is not allowed",
  );

const httpsUrl = z.string().refine((value) => {
  try {
    const url = new URL(value);
    return (
      url.protocol === "https:" &&
      !url.username &&
      !url.password &&
      !url.search &&
      !url.hash &&
      !/[\s$%{]/.test(value)
    );
  } catch {
    return false;
  }
}, "URL must be HTTPS without credentials, query and interpolation");

const RequirementSchema = z
  .object({
    replicas: z.number().int().positive(),
    cpu: z.number().int().positive(),
    memoryMiB: z.number().int().positive(),
    limitCpu: z.number().int().positive(),
    limitMemoryMiB: z.number().int().positive(),
    spread: z.boolean().optional(),
  })
  .strict()
  .refine((r) => r.limitCpu >= r.cpu, "limitCpu cannot be less than cpu")
  .refine((r) => r.limitMemoryMiB >= r.memoryMiB, "limitMemoryMiB cannot be less than memoryMiB");

const SecretBindingSchema = z
  .object({
    source: z.enum(["env", "infisical"]),
    key: z.string().min(1),
    /** Overrides the version of only this Docker secret for targeted rotation. */
    version: secretVersion.optional(),
    consumers: z.array(z.string().min(1)).nonempty(),
  })
  .strict();

/**
 * An existing Docker Swarm cluster. The servers, the network between them and Swarm are prepared by the operator;
 * the generator only sets the node labels that placement relies on.
 */
const ClusterSchema = z
  .object({
    /** One runtime, one server: each runtime replica is pinned to the node with its label. */
    runtimeNodes: z
      .array(z.string().regex(namePattern))
      .nonempty()
      .refine((names) => new Set(names).size === names.length, "runtimeNodes names are unique")
      .optional(),
  })
  .strict();

const CloudObservabilitySchema = z
  .object({
    mode: z.literal("grafana-cloud"),
    cluster: z.string().regex(namePattern, "a stable cluster name is required"),
    alloyImage: image,
    nodeExporterImage: image,
    /**
     * `diagnostic` keeps error texts, fields, causes and full stacks in logs and Sentry.
     * Only for environments without real data; not allowed for production.
     */
    detail: z.enum(["redacted", "diagnostic"]).default("redacted"),
    metrics: z
      .object({
        endpoint: httpsUrl,
        username: z.string().regex(/^[0-9]+$/, "Grafana Cloud username is a numeric tenant ID"),
        tokenSecret: z.string().regex(envKeyPattern),
        intervalSeconds: z.number().int().min(15).max(300).default(30),
        sampleLimit: z.number().int().min(100).max(100000).default(20000),
      })
      .strict(),
    logs: z
      .object({
        endpoint: httpsUrl,
        username: z.string().regex(/^[0-9]+$/, "Grafana Cloud username is a numeric tenant ID"),
        tokenSecret: z.string().regex(envKeyPattern),
        maxLineBytes: z.number().int().min(1024).max(262144).default(16384),
        rate: z.number().int().min(1).max(10000).default(500),
        burst: z.number().int().min(1).max(20000).default(1000),
        level: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
      })
      .strict()
      .refine((logs) => logs.burst >= logs.rate, "burst cannot be less than rate"),
    sentry: z
      .object({
        dsnSecret: z.string().regex(envKeyPattern),
        errorsSampleRate: z.number().min(0).max(1),
        tracesSampleRate: z.number().min(0).max(1),
        /** Send expected 4xx/validation/auth errors as warning. */
        captureExpectedErrors: z.boolean().default(false),
      })
      .strict(),
  })
  .strict();

const RouteSchema = z
  .object({
    name: z.string().regex(namePattern),
    hostname: z
      .string()
      .regex(
        /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/,
        "hostname: lowercase FQDN",
      ),
    service: z.string().regex(namePattern),
    port: z.number().int().positive().max(65535),
    pathPrefix: z.string().regex(/^\/[a-zA-Z0-9/_.-]*$/),
  })
  .strict();

const EnvironmentObject = z
  .object({
    version: z.literal(1, { error: "environment.version must be 1" }),
    name: z.string().regex(namePattern).max(20, "environment name: up to 20 characters a-z0-9-"),
    /**
     * Version of the environment's secret set. It is part of Docker secret names: a value is rotated
     * by releasing a bundle with a new version, not by overwriting an existing secret.
     */
    secretsVersion: secretVersion,
    timeoutSeconds: z.number().int().positive().default(900),
    images: z.object({ runtime: image, traefik: image, cloudflared: image }).strict(),
    cluster: ClusterSchema.prefault({}),
    runtimeRequirements: z
      .record(z.string(), RequirementSchema)
      .refine((value) => Object.keys(value).length > 0, "specify runtimeRequirements"),
    adminRequirement: RequirementSchema,
    gatewayRequirement: RequirementSchema,
    migrationRequirement: RequirementSchema,
    routes: z.array(RouteSchema).nonempty("explicit routes are required"),
    env: z.record(z.string(), z.string()).prefault({}),
    secrets: z.record(z.string(), SecretBindingSchema).prefault({}),
    infisical: z
      .object({
        url: httpsUrl,
        projectId: z.string().min(1),
        environment: z.string().min(1),
        path: z.string().min(1),
      })
      .strict()
      .optional(),
    observability: z
      .union([z.object({ mode: z.literal("disabled") }).strict(), CloudObservabilitySchema])
      .optional(),
  })
  .strict();

export type Environment = z.infer<typeof EnvironmentObject>;
const EnvironmentSchema = EnvironmentObject.superRefine(validateEnvironmentInvariants);

export type Requirement = z.infer<typeof RequirementSchema>;
export type SecretBinding = z.infer<typeof SecretBindingSchema>;
export type CloudObservability = z.infer<typeof CloudObservabilitySchema>;

function validateEnvironmentInvariants(env: Environment, ctx: z.RefinementCtx): void {
  const issue = (message: string, path: (string | number)[] = []) =>
    ctx.addIssue({ code: z.ZodIssueCode.custom, message, path });

  const runtimeNodes = env.cluster.runtimeNodes;
  if (
    runtimeNodes &&
    (runtimeNodes.length !== Object.keys(env.runtimeRequirements).length ||
      !runtimeNodes.every((name) => env.runtimeRequirements[name]?.replicas === 1))
  ) {
    issue("runtimeNodes must list all runtimeRequirements, each with replicas: 1", [
      "cluster",
      "runtimeNodes",
    ]);
  }

  // Key material is never part of a Docker service specification.
  if ("IAM_APPLICATION_AUTH_ROOT_KEYS" in env.env) {
    issue("IAM_APPLICATION_AUTH_ROOT_KEYS must be bound in secrets", [
      "env",
      "IAM_APPLICATION_AUTH_ROOT_KEYS",
    ]);
  }
  for (const key of Object.keys(env.env)) {
    if (!envKeyPattern.test(key)) {
      issue(`invalid env name ${key}`, ["env", key]);
    }
    if ((reservedEnvironmentKeys as readonly string[]).includes(key)) {
      issue(`${key} is set by the deployment stack`, ["env", key]);
    }
  }
  for (const [key, binding] of Object.entries(env.secrets)) {
    if (!envKeyPattern.test(key)) {
      issue(`invalid secret name ${key}`, ["secrets", key]);
    }
    if (
      (reservedEnvironmentKeys as readonly string[]).includes(key) ||
      key === "ZAYTRA_ENVIRONMENT"
    ) {
      issue(`reserved secret name ${key}`, ["secrets", key]);
    }
    if (Object.hasOwn(env.env, key)) {
      issue(`${key} is set both in env and in secrets`, ["secrets", key]);
    }
    if (binding.source === "infisical" && !env.infisical) {
      issue("infisical url/projectId/environment/path are required", ["infisical"]);
    }
  }
  if (new Set(env.routes.map((route) => route.name)).size !== env.routes.length) {
    issue("routes names must be unique", ["routes"]);
  }
  // A deployed environment is always live; sandbox exists only locally and in e2e.
  if (!["staging", "production"].includes(env.env.ZAYTRA_ENVIRONMENT ?? "")) {
    issue("ZAYTRA_ENVIRONMENT must be staging or production", ["env", "ZAYTRA_ENVIRONMENT"]);
  }
  validateObservability(env, issue);
}

function validateObservability(
  env: Environment,
  issue: (message: string, path?: (string | number)[]) => void,
): void {
  const o = env.observability;
  if (!o || o.mode === "disabled") {
    return;
  }
  for (const key of observabilityManagedKeys) {
    if (key in env.env || key in env.secrets) {
      issue(`${key} is managed by the observability profile`, ["env", key]);
    }
  }
  if (!/^[A-Za-z0-9_.@+-]{1,128}$/.test(env.env.ZAYTRA_VERSION ?? "")) {
    issue("observability requires ZAYTRA_VERSION", ["env", "ZAYTRA_VERSION"]);
  }
  if (!/^[a-f0-9]{7,64}$/.test(env.env.ZAYTRA_COMMIT ?? "")) {
    issue("observability requires ZAYTRA_COMMIT", ["env", "ZAYTRA_COMMIT"]);
  }
  if (o.detail === "diagnostic" && env.env.ZAYTRA_ENVIRONMENT === "production") {
    issue("observability.detail: diagnostic is not allowed for production", [
      "observability",
      "detail",
    ]);
  }

  const app = [
    ...Object.keys(env.runtimeRequirements).map((name) => `runtime-${name}`),
    "admin",
    "gateway-admin",
    "migration",
  ];
  const bindings = [
    [o.metrics.tokenSecret, ["alloy-metrics"]],
    [o.logs.tokenSecret, ["alloy-logs"]],
    [o.sentry.dsnSecret, app],
  ] as const;
  if (new Set(bindings.map(([key]) => key)).size !== 3) {
    issue("use separate secrets for metrics, logs and Sentry", ["observability"]);
  }
  for (const [key, consumers] of bindings) {
    const binding = env.secrets[key];
    if (!binding) {
      issue(`no observability secret binding ${key}`, ["secrets", key]);
      continue;
    }
    if (
      binding.consumers.length !== consumers.length ||
      !consumers.every((consumer) => binding.consumers.includes(consumer))
    ) {
      issue(`secret ${key}: consumers must be ${consumers.join(", ")}`, [
        "secrets",
        key,
        "consumers",
      ]);
    }
  }
}

export function readEnvironment(value: unknown): Environment {
  const result = EnvironmentSchema.safeParse(value);
  if (result.success) {
    return result.data;
  }
  const issues = result.error.issues
    .map((issue) => `  - ${issue.path.join(".") || "<root>"}: ${issue.message}`)
    .join("\n");
  throw new Error(`The environment profile failed validation:\n${issues}`, { cause: result.error });
}
