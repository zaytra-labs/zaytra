import { z } from "zod";

const port = z.coerce.number().int().min(1).max(65535);
const disabled = z.object({ enabled: z.literal(false).optional() }).strip();
const metrics = z.union([disabled, z.object({ enabled: z.literal(true) }).strict()]);
const logging = z.union([
  disabled,
  z
    .object({
      enabled: z.literal(true),
      level: z.enum(["trace", "debug", "info", "warn", "error", "fatal"]).default("info"),
    })
    .strict(),
]);
const sample = z
  .union([
    z.number(),
    z
      .string()
      .regex(/^(?:0(?:\.\d+)?|1(?:\.0+)?)$/)
      .transform(Number),
  ])
  .pipe(z.number().min(0).max(1));
const sampling = z.union([
  disabled,
  z.object({ enabled: z.literal(true), sample_rate: sample }).strict(),
]);
export const ObservabilityConfigSchema = z
  .union([
    disabled,
    z
      .object({
        enabled: z.literal(true),
        /** `diagnostic` keeps log messages, fields and full errors. Never in production. */
        detail: z.enum(["redacted", "diagnostic"]).default("redacted"),
        metrics: metrics.optional(),
        logging: logging.optional(),
        sentry: z
          .union([
            disabled,
            z
              .object({
                enabled: z.literal(true),
                dsn: z
                  .string()
                  .url()
                  .refine((value) => {
                    let url: URL;
                    try {
                      url = new URL(value);
                    } catch {
                      return false;
                    }
                    return (
                      /^https?:$/.test(url.protocol) &&
                      Boolean(url.username) &&
                      !url.password &&
                      !url.search &&
                      !url.hash &&
                      /\/\d+$/.test(url.pathname)
                    );
                  }, "Invalid Sentry DSN"),
                errors: sampling.optional(),
                traces: sampling.optional(),
                /** Report expected 4xx/validation/auth errors as warnings. */
                expected_errors: z.boolean().default(false),
              })
              .strict(),
          ])
          .optional(),
        collectors: z
          .object({
            interval_ms: z.coerce.number().int().min(1000).default(15000),
            timeout_ms: z.coerce.number().int().min(1).max(30000).default(5000),
            concurrency: z.coerce.number().int().min(1).max(8).default(1),
          })
          .strict()
          .refine(
            (value) => value.timeout_ms < value.interval_ms,
            "Collector timeout must be below interval",
          )
          .optional(),
        shutdown_timeout_ms: z.coerce.number().int().min(1).max(10000).default(1000),
      })
      .strict(),
  ])
  .optional();
export type ObservabilityConfig = z.infer<typeof ObservabilityConfigSchema>;

/** Zod union errors contain input values; export only known schema paths and fixed reasons. */
export function observabilityConfigurationError(error: z.ZodError): Error {
  const keys = new Set([
    "observability",
    "enabled",
    "detail",
    "expected_errors",
    "metrics",
    "logging",
    "level",
    "sentry",
    "dsn",
    "errors",
    "traces",
    "sample_rate",
    "collectors",
    "interval_ms",
    "timeout_ms",
    "concurrency",
    "shutdown_timeout_ms",
  ]);
  const paths = new Set<string>();
  const visit = (issues: readonly z.ZodIssue[]) => {
    for (const issue of issues) {
      if (issue.code === "invalid_union") {
        for (const branch of issue.errors) {
          visit(branch);
        }
        continue;
      }
      const path = issue.path
        .filter((part) => typeof part === "string" && keys.has(part))
        .join(".");
      if (path) {
        paths.add(path);
      }
    }
  };
  visit(error.issues);
  return new Error(
    `Invalid observability configuration: ${[...paths].join(", ") || "enabled adapter parameters"}; expected configured schema types, formats and ranges`,
  );
}

/** Standalone gateways use the same schema; no service topology is required. */
export function gatewayRuntimeConfig(env: NodeJS.ProcessEnv) {
  const flag = (name: string) => {
    const value = env[name];
    if (value === undefined || value === "false") {
      return false;
    }
    if (value === "true") {
      return true;
    }
    throw new Error(`Invalid ${name}: expected true or false`);
  };
  const enabled = flag("ZAYTRA_OBSERVABILITY_ENABLED");
  const parsed = ObservabilityConfigSchema.safeParse(
    enabled
      ? {
          enabled,
          detail: env.ZAYTRA_OBSERVABILITY_DETAIL,
          metrics: { enabled: flag("ZAYTRA_METRICS_ENABLED") },
          logging: { enabled: flag("ZAYTRA_LOGGING_ENABLED"), level: env.ZAYTRA_LOG_LEVEL },
          sentry: flag("SENTRY_ENABLED")
            ? {
                enabled: true,
                dsn: env.SENTRY_DSN,
                errors: flag("SENTRY_ERRORS_ENABLED")
                  ? { enabled: true, sample_rate: env.SENTRY_ERRORS_SAMPLE_RATE }
                  : undefined,
                traces: flag("SENTRY_TRACES_ENABLED")
                  ? { enabled: true, sample_rate: env.SENTRY_TRACES_SAMPLE_RATE }
                  : undefined,
                expected_errors: flag("SENTRY_EXPECTED_ERRORS_ENABLED"),
              }
            : undefined,
          shutdown_timeout_ms: env.ZAYTRA_OBSERVABILITY_SHUTDOWN_TIMEOUT_MS,
        }
      : undefined,
  );
  if (!parsed.success) {
    throw observabilityConfigurationError(parsed.error);
  }
  const ports = z
    .object({ admin: port.default(4101) })
    .safeParse({ admin: env.ZAYTRA_ADMIN_HEALTH_PORT });
  if (!ports.success) {
    throw new Error("Invalid gateway health port: use a port in [1, 65535]");
  }
  const host = env.ZAYTRA_HEALTH_HOST ?? "0.0.0.0";
  if (!host || /[\s/$]/.test(host)) {
    throw new Error("Invalid ZAYTRA_HEALTH_HOST");
  }
  return { observability: parsed.data, ports: ports.data, host };
}
