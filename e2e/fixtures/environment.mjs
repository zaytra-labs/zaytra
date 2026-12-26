import { generateKeyPairSync, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { devNull } from "node:os";
import { resolve, relative } from "node:path";
import { parse, stringify } from "yaml";
import { POSTGRES_PORT, STAND_SUFFIX, standPort } from "./stand.ts";

/** Every port of the configuration, but not a duration. */
const CONFIG_PORT = /(?<=(?<!_ms): ?|:)1[1-8]\d{3}\b/g;

/** `configure` changes the configuration of the stand before any process reads it. */
export function environment(topology, configure) {
  if (!["monolith", "distributed"].includes(topology)) {
    throw new Error("Unknown topology");
  }
  const directory = resolve(".zaytra/migration", topology + STAND_SUFFIX);
  mkdirSync(directory, { recursive: true });
  const source = readFileSync("zaytra.e2e.yml", "utf8").replace(CONFIG_PORT, (port) =>
    String(port === "15432" ? POSTGRES_PORT : standPort(Number(port))),
  );
  const config = parse(source, { merge: true });
  // A Media test can count every object in the bucket. Each stand has its own S3 server.
  config.shared.s3.default.endpoint = `http://localhost:${standPort(19000)}`;
  config.services.media.s3.endpoint = config.shared.s3.default.endpoint;
  config.global.log_level = "warn";
  config.workflows.drain_timeout_ms = 1000;
  config.services["workflow-control"].control_plane = {
    ...config.services["workflow-control"].control_plane,
    executor_timeout_seconds: 40,
  };
  const runId = randomUUID().replaceAll("-", "");
  const databases = {
    business: `migration_${runId}_business`,
    zaytra_dbos: `migration_${runId}_dbos`,
  };
  if (process.env.E2E_CACHE === "1") {
    config.cache = { mode: "on", namespace: databases.business };
  }
  config.shared.db.default.database = databases.business;
  for (const service of Object.values(config.services)) {
    if (service.db) {
      service.db.database = databases.business;
    }
  }
  config.workflows.dbos_database_url = `postgresql://postgres:postgres@localhost:${POSTGRES_PORT}/${databases.zaytra_dbos}`;
  config.gateway.admin.access_resolver_url = `http://127.0.0.1:${standPort(11010)}/internal/admin-context/resolve`;
  if (topology === "monolith") {
    config.global.runtime = "monolith";
    config.runtimes = {
      monolith: {
        ...config.runtimes["core-api"],
        roles: ["api", "worker", "scheduler"],
        worker_groups: ["operations", "mutations", "maintenance"],
      },
    };
  }
  configure?.(config);
  const runtimeConfigs = {};
  for (const runtime of Object.keys(config.runtimes)) {
    const runtimeConfig = structuredClone(config);
    // Notifications listens for metrics in every role; separate ports are needed on one machine.
    if (runtime === "background") {
      runtimeConfig.services.notifications.ports.metrics = standPort(13044);
    }
    const path = resolve(directory, `${runtime}.yml`);
    writeFileSync(path, stringify(runtimeConfig));
    runtimeConfigs[runtime] = relative(process.cwd(), path);
  }
  const configFile = resolve(directory, "config.yml");
  writeFileSync(configFile, stringify(config));
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const secret = () => randomBytes(32).toString("base64");
  const tokens = Object.fromEntries(Object.keys(config.runtimes).map((name) => [name, secret()]));
  const env = {
    ...process.env,
    // Bootstrap would add the variables of the developer .env that are not set here.
    DOTENV_CONFIG_PATH: devNull,
    TZ: "UTC",
    ZAYTRA_SUPERGRAPH_FILE: resolve(directory, "supergraph-admin.graphql"),
    CONFIG_FILE: relative(process.cwd(), configFile),
    UPSTASH_REDIS_REST_URL: "http://127.0.0.1:18079",
    UPSTASH_REDIS_REST_TOKEN: "migration-local-redis-token",
    APPS_SECRET_MASTER_KEY: secret(),
    SMTP_CREDENTIAL_MASTER_KEY: `base64:${secret()}`,
    ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN: secret(),
    ADMIN_CONTEXT_ACTIVE_KID: "migration",
    ADMIN_CONTEXT_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    ADMIN_CONTEXT_PUBLIC_KEYS: JSON.stringify({
      migration: publicKey.export({ type: "spki", format: "pem" }).toString(),
    }),
    ADMIN_AUTH_CLIENT_SECRET: randomBytes(32).toString("base64url"),
    IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION: "1",
    IAM_APPLICATION_AUTH_ROOT_KEYS: JSON.stringify({ 1: secret() }),
    ZAYTRA_BROKER_TOKENS: JSON.stringify(tokens),
  };
  const endpoints = {
    databases,
    postgres: process.env.E2E_POSTGRES_CONTAINER ?? "zaytra-migration-postgres",
    gateway: `http://127.0.0.1:${standPort(14001)}`,
    iam: `http://127.0.0.1:${standPort(11010)}`,
    proxy: `http://127.0.0.1:${standPort(15000)}`,
    resolverToken: env.ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN,
    brokers: Object.entries(config.runtimes)
      .filter(([, value]) => value.roles.includes("api"))
      .map(([runtime, value]) => ({ runtime, url: value.broker.base_url, token: tokens[runtime] })),
  };
  const endpointsFile = resolve(directory, "endpoints.json");
  writeFileSync(endpointsFile, JSON.stringify(endpoints), { mode: 0o600 });
  env.E2E_ENDPOINTS = endpointsFile;
  return { config, env, tokens, directory, databases, runtimeConfigs };
}
