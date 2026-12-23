import { assert, type Environment, type Json } from "./model.js";
import { isCloud } from "./observability.js";

export const iamRootKeysSecret = "IAM_APPLICATION_AUTH_ROOT_KEYS";
export const iamActiveKeyVersion = "IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION";

interface Process {
  readonly name: string;
  /** Services hosted by a runtime. Platform processes host none. */
  readonly services?: readonly string[];
}

const runtime = (process: Process) => process.services !== undefined;
const hosts = (service: string) => (process: Process) =>
  process.services?.includes(service) ?? false;
const only = (name: string) => (process: Process) => process.name === name;

/**
 * Secrets that platform code reads from the process environment, with the processes that read them.
 * Secrets referenced by the Zaytra configuration are derived from the configuration itself.
 */
const environmentReaders: Record<string, (process: Process) => boolean> = {
  [iamRootKeysSecret]: hosts("iam"),
  IAM_PLATFORM_SMTP_URL: hosts("iam"),
  APPS_SECRET_MASTER_KEY: hosts("apps"),
  ADMIN_AUTH_CLIENT_SECRET: (process) => only("admin")(process) || hosts("iam")(process),
  OPS_AUTH_CLIENT_SECRET: (process) => only("admin")(process) || hosts("iam")(process),
  ADMIN_AUTH_COOKIE_KEYS: only("admin"),
  OPS_AUTH_COOKIE_KEYS: only("admin"),
  ADMIN_CONTEXT_PRIVATE_KEY: only("gateway-admin"),
  ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN: (process) =>
    only("gateway-admin")(process) || hosts("iam")(process),
  ADMIN_CONTEXT_PUBLIC_KEYS: runtime,
  ZAYTRA_BROKER_TOKEN: runtime,
  ZAYTRA_BROKER_TOKENS: runtime,
  ZAYTRA_WORKFLOW_ADMISSION_SECRET: runtime,
  UPSTASH_REDIS_REST_URL: runtime,
  UPSTASH_REDIS_REST_TOKEN: runtime,
  OPS_GATEWAY_TOKEN: (process) => only("admin")(process) || hosts("iam")(process),
  DATABASE_URL: only("migration"),
};

/** The part of the configuration whose values the process uses. */
function configurationOf(process: Process, config: Json): unknown {
  if (process.services) {
    const { shared: _shared, admin: _admin, gateway: _gateway, services, ...common } = config;
    return [common, process.services.map((service) => services?.[service])];
  }
  if (process.name === "migration") {
    return [
      config.shared?.db,
      config.shared?.database,
      Object.values(config.services ?? {}).map((service) => [
        (service as Json).db,
        (service as Json).database,
      ]),
      config.workflows?.dbos_database_url,
      config.observability,
    ];
  }
  if (process.name === "admin") {
    return [config.admin, config.observability];
  }
  // The gateway takes service names and permission catalogs from the configuration, not credentials.
  return [config.gateway, config.observability];
}

/** Variables of the process. A variable with an explicit fallback may stay unbound. */
function variables(process: Process, config: Json): Map<string, { optional: boolean }> {
  const names = new Map<string, { optional: boolean }>();
  const source = JSON.stringify(configurationOf(process, config));
  for (const [, name, fallback] of source.matchAll(/\$\{([^}:]+)(:-)?/g)) {
    const optional = fallback !== undefined && (names.get(name!)?.optional ?? true);
    names.set(name!, { optional });
  }
  return names;
}

/**
 * Checks that every process receives exactly the secrets it uses.
 *
 * A missing consumer of a bound secret fails here rather than at container startup. A consumer without a use is
 * rejected as well, so a key does not reach a process only because its name is in a shared file.
 * Runtimes host project services that may read their own variables, so a secret unknown to the
 * platform is accepted there and rejected in the platform processes, which run no project code.
 */
export function validateSecretConsumers(env: Environment, config: Json, app: Json): void {
  const processes: Process[] = [
    ...Object.entries(config.runtimes as Record<string, Json>).map(([name, value]) => ({
      name: `runtime-${name}`,
      services: value.services as string[],
    })),
    ...Object.keys(app.services)
      .filter((name) => !name.startsWith("runtime-"))
      .map((name) => ({ name })),
    { name: "migration" },
  ];
  const needs = new Map(processes.map((process) => [process, variables(process, config)]));
  const sentry = isCloud(env) ? env.observability.sentry.dsnSecret : undefined;

  for (const [key, { consumers }] of Object.entries(env.secrets)) {
    // The observability profile fixes the consumers of its own secrets.
    if (key === sentry) {
      continue;
    }
    for (const [process, used] of needs) {
      const bound = consumers.includes(process.name);
      if (used.has(key)) {
        assert(
          bound || used.get(key)!.optional,
          `zaytra.yml uses ${key} in ${process.name}: add this consumer`,
        );
        continue;
      }
      const reads = environmentReaders[key];
      if (!bound) {
        assert(!reads?.(process), `${process.name} reads ${key}: add this consumer`);
        continue;
      }
      const configured = [...needs.values()].some((names) => names.has(key));
      const allowed = reads ? reads(process) : runtime(process) && !configured;
      assert(allowed, `${process.name} does not use ${key}: remove this consumer`);
    }
  }

  const iam = processes.filter(hosts("iam"));
  if (iam.length === 0) {
    return;
  }
  const binding = env.secrets[iamRootKeysSecret];
  assert(binding, `IAM needs its root keys: bind the secret ${iamRootKeysSecret}`);
  for (const { name } of iam) {
    assert(
      binding.consumers.includes(name),
      `${name} hosts IAM: add it to the consumers of ${iamRootKeysSecret}`,
    );
  }
  assert(
    /^[1-9]\d{0,8}$/.test(env.env[iamActiveKeyVersion] ?? ""),
    `IAM needs a positive integer env.${iamActiveKeyVersion}`,
  );
}
