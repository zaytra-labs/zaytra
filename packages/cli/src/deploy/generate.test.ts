import assert from "node:assert/strict";
import { execFile, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { promisify } from "node:util";
import { afterEach, describe, test } from "node:test";
import { parse, stringify } from "yaml";
import { parseConfigYaml } from "@zaytra/service-config";
import { generateDeployment } from "./generate.js";
import { readEnvironment } from "./model.js";
import { alloyFiles } from "./observability.js";
import { projectImageLayout, swarm } from "./swarm.js";

const execFileAsync = promisify(execFile);
const repositoryRoot = resolve(import.meta.dirname, "../../../..");
const temporaryDirectories: string[] = [];

type Secrets = "env" | "infisical";

function environment(secrets: Secrets = "env", replicas = 1) {
  return {
    version: 1,
    name: `${secrets === "env" ? "stage" : "secrets"}-${replicas}`,
    secretsVersion: "v1",
    images: {
      runtime: "registry.example/zaytra:1.2.3",
      traefik: "registry.example/traefik:3.7.13",
      cloudflared: "registry.example/cloudflared:2026.9.1",
    },
    runtimeRequirements: {
      api: {
        replicas,
        cpu: 500,
        memoryMiB: 512,
        limitCpu: 1000,
        limitMemoryMiB: 1024,
        spread: replicas > 1,
      },
    },
    adminRequirement: {
      replicas: 1,
      cpu: 100,
      memoryMiB: 128,
      limitCpu: 500,
      limitMemoryMiB: 512,
    },
    gatewayRequirement: {
      replicas: 1,
      cpu: 100,
      memoryMiB: 128,
      limitCpu: 500,
      limitMemoryMiB: 512,
    },
    migrationRequirement: {
      replicas: 1,
      cpu: 200,
      memoryMiB: 256,
      limitCpu: 500,
      limitMemoryMiB: 512,
    },
    routes: [
      {
        name: "admin",
        hostname: "admin.example.test",
        service: "gateway-admin",
        port: 4001,
        pathPrefix: "/graphql",
      },
      {
        name: "auth",
        hostname: "auth.example.test",
        service: "runtime-api",
        port: 10010,
        pathPrefix: "/auth/",
      },
    ],
    env: {
      LOG_LEVEL: "info",
      ZAYTRA_ENVIRONMENT: "staging",
      APPS_PUBLIC_BASE_URL: "https://apps.example.test",
      IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION: "1",
    },
    secrets: {
      IAM_APPLICATION_AUTH_ROOT_KEYS: {
        source: secrets,
        key: "IAM_APPLICATION_AUTH_ROOT_KEYS",
        consumers: ["runtime-api"],
      },
      DATABASE_PASSWORD: {
        source: secrets,
        key: secrets === "infisical" ? "DATABASE_PASSWORD" : "TEST_DATABASE_PASSWORD",
        consumers: ["runtime-api", "migration"],
      },
    },
    ...(secrets === "infisical"
      ? {
          infisical: {
            url: "https://secrets.example.test",
            projectId: "project",
            environment: "test",
            path: "/zaytra",
          },
        }
      : {}),
  };
}

function cloudEnvironment() {
  const env: any = environment();
  env.env.ZAYTRA_VERSION = "release-123";
  env.env.ZAYTRA_COMMIT = "a".repeat(40);
  env.observability = {
    mode: "grafana-cloud",
    cluster: "test-cluster",
    alloyImage: "grafana/alloy:v1.19.2",
    nodeExporterImage: "prom/node-exporter:v1.12.1",
    metrics: {
      endpoint: "https://metrics.grafana.net/api/prom/push",
      username: "123",
      tokenSecret: "METRICS_TOKEN",
    },
    logs: {
      endpoint: "https://logs.grafana.net/loki/api/v1/push",
      username: "456",
      tokenSecret: "LOGS_TOKEN",
    },
    sentry: { dsnSecret: "CLOUD_SENTRY_DSN", errorsSampleRate: 1, tracesSampleRate: 0.02 },
  };
  env.secrets.METRICS_TOKEN = { source: "env", key: "METRICS_TOKEN", consumers: ["alloy-metrics"] };
  env.secrets.LOGS_TOKEN = { source: "env", key: "LOGS_TOKEN", consumers: ["alloy-logs"] };
  env.secrets.CLOUD_SENTRY_DSN = {
    source: "env",
    key: "CLOUD_SENTRY_DSN",
    consumers: ["runtime-api", "admin", "gateway-admin", "migration"],
  };
  return env;
}

// The configuration is written the same way as the production one: with anchors and merge keys.
const configYaml = `
shared:
  runtimes:
    default: &runtime_default
      health_port: 8081

admin:
  enabled: true
  server:
    host: 0.0.0.0
    port: 3000

services:
  iam:
    enabled: true
    ports:
      admin_graphql: 10011
      iam_http: 10010
    database:
      password: \${DATABASE_PASSWORD}

runtimes:
  api:
    <<: *runtime_default
    roles: [api]
    services: [iam]
    broker:
      base_url: http://localhost:10000
    deployment:
      replicas: 99
`;
const config = parseConfigYaml(configYaml) as any;

async function fixture(secrets: Secrets = "env", replicas = 1) {
  const directory = await mkdtemp(join(tmpdir(), "zaytra-deploy-test-"));
  temporaryDirectories.push(directory);
  const environmentFile = join(directory, "environment.yml");
  const configFile = join(directory, "zaytra.yml");
  await writeFile(environmentFile, stringify(environment(secrets, replicas)));
  await writeFile(configFile, configYaml);
  return { directory, environmentFile, configFile, output: join(directory, "bundle") };
}

async function generate(secrets: Secrets = "env", replicas = 1, overrides?: string) {
  const item = await fixture(secrets, replicas);
  const previous = process.cwd();
  process.chdir(repositoryRoot);
  try {
    item.output = await generateDeployment({
      config: item.configFile,
      environment: item.environmentFile,
      overrides,
    });
  } finally {
    process.chdir(previous);
  }
  return item;
}

async function json(path: string) {
  return JSON.parse(await readFile(path, "utf8"));
}

afterEach(async () => {
  await Promise.all(
    temporaryDirectories
      .splice(0)
      .map((directory) => rm(directory, { recursive: true, force: true })),
  );
});

describe("deployment bundle generation", () => {
  test(
    "Alloy accepts both generated pipelines",
    { skip: !process.env.ZAYTRA_VALIDATE_ALLOY_IMAGE },
    async () => {
      const env = readEnvironment(cloudEnvironment());
      for (const [name, content] of Object.entries(alloyFiles(env, config))) {
        await new Promise<void>((resolve, reject) => {
          const child = spawn(
            "docker",
            [
              "run",
              "--rm",
              "-i",
              "--entrypoint",
              "/bin/alloy",
              process.env.ZAYTRA_VALIDATE_ALLOY_IMAGE!,
              "validate",
              "/dev/stdin",
            ],
            { stdio: ["pipe", "pipe", "pipe"] },
          );
          let output = "";
          child.stdout.on("data", (chunk) => {
            output += chunk;
          });
          child.stderr.on("data", (chunk) => {
            output += chunk;
          });
          child.on("error", reject);
          child.on("close", (code) =>
            code === 0 ? resolve() : reject(new Error(`${name}: ${output}`)),
          );
          child.stdin.end(content);
        });
      }
    },
  );

  test("SC-dp7b: a new release replaces the previous one, a failed one keeps it", async () => {
    const item = await fixture();
    const generateRelease = () =>
      generateDeployment({ config: item.configFile, environment: item.environmentFile });
    const output = await generateRelease();
    assert.equal(output, join(item.directory, "release"));
    await writeFile(join(output, "stale.txt"), "stale\n");
    assert.equal(await generateRelease(), output);
    await assert.rejects(stat(join(output, "stale.txt")), { code: "ENOENT" });
    const files = (await readdir(output, { recursive: true })).sort();
    const profile = await readFile(item.environmentFile, "utf8");
    await writeFile(item.environmentFile, `${profile}\nunknownKey: true\n`);
    await assert.rejects(generateRelease());
    assert.deepEqual((await readdir(output, { recursive: true })).sort(), files);
    assert.deepEqual((await readdir(item.directory)).sort(), [
      "environment.yml",
      "release",
      "zaytra.yml",
    ]);
  });

  test("generates a wired Grafana Cloud and Sentry bundle with isolated secret consumers", async () => {
    const item = await fixture();
    await writeFile(item.environmentFile, stringify(cloudEnvironment()));
    item.output = await generateDeployment({
      config: item.configFile,
      environment: item.environmentFile,
    });
    const app = await json(join(item.output, "swarm/application.generated.json"));
    const platform = await json(join(item.output, "swarm/platform.generated.json"));
    const cfg = parse(await readFile(join(item.output, "configs/zaytra.yml"), "utf8"));
    const metrics = await readFile(join(item.output, "configs/alloy-metrics.alloy"), "utf8");
    const logs = await readFile(join(item.output, "configs/alloy-logs.alloy"), "utf8");
    const requirements = await json(join(item.output, "requirements.json"));
    assert.equal(cfg.observability.sentry.dsn, "${CLOUD_SENTRY_DSN}");
    assert.equal(cfg.observability.collectors.interval_ms, 30000);
    assert.equal(cfg.observability.metrics.enabled, true);
    assert.equal(cfg.runtimes.api.health_host, "0.0.0.0");
    assert.equal(app.services["gateway-admin"].environment.ZAYTRA_ADMIN_HEALTH_PORT, "4101");
    assert.match(app.services["gateway-admin"].healthcheck.test.at(-1), /4101\/ready/);
    assert.equal(
      app.services["gateway-admin"].environment.ZAYTRA_SENTRY_DSN_SECRET,
      "CLOUD_SENTRY_DSN",
    );
    assert.equal(app.services["gateway-admin"].environment.SENTRY_DSN, undefined);
    assert.equal(platform.services["alloy-logs"].deploy.mode, "global");
    assert.equal(platform.services["alloy-metrics"].deploy.replicas, 1);
    assert.equal(platform.services["alloy-logs"].volumes[1].read_only, true);
    assert.equal(
      app.services["runtime-api"].logging.options.labels,
      "zaytra.environment,zaytra.runtime",
    );
    assert.doesNotMatch(JSON.stringify(platform), /published|privileged/);
    const swarmCollector = platform.services["swarm-collector"];
    assert.deepEqual(swarmCollector.networks, ["monitoring"]);
    assert.equal(swarmCollector.deploy.mode, "global");
    assert.equal(swarmCollector.read_only, true);
    assert.deepEqual(swarmCollector.cap_drop, ["ALL"]);
    assert.equal(swarmCollector.volumes[0].source, "/var/run/docker.sock");
    assert.equal(platform.services["node-exporter"].deploy.mode, "global");
    assert.equal(platform.services["node-exporter"].volumes[0].bind.propagation, "rslave");
    assert.ok(platform.services["alloy-metrics"].networks.includes("monitoring"));
    assert.equal(platform.networks.monitoring.driver_opts.encrypted, "");
    for (const [name, service] of Object.entries(platform.services)) {
      if (name !== "swarm-collector") {
        assert.doesNotMatch(JSON.stringify(service), /docker\.sock/);
      }
    }
    assert.doesNotMatch(JSON.stringify(app), /monitoring|docker\.sock/);
    assert.match(
      await readFile(join(item.output, "runtime/swarm-collector.mjs"), "utf8"),
      /export async function collect/,
    );
    assert.match(metrics, /tasks\.zaytra-stage-1-platform_swarm-collector/);
    assert.match(metrics, /tasks\.zaytra-stage-1-platform_node-exporter/);
    assert.match(metrics, /tasks\.zaytra-stage-1-app_runtime-api/);
    assert.match(metrics, /password_file = "\/run\/secrets\/METRICS_TOKEN"/);
    assert.match(metrics, /max_keepalive_time = "2h"/);
    assert.doesNotMatch(logs, /prometheus.scrape|METRICS_TOKEN/);
    assert.match(logs, /stage.structured_metadata/);
    assert.match(logs, /stage.label_drop/);
    assert.ok(!requirements.environment.includes("GRAFANA_AUTH"));
    await assert.rejects(stat(join(item.output, "terraform")), { code: "ENOENT" });
    const manifest = await json(join(item.output, "manifest.json"));
    for (const [name, expected] of Object.entries(manifest.files)) {
      assert.equal(
        createHash("sha256")
          .update(await readFile(join(item.output, name)))
          .digest("hex"),
        expected,
        name,
      );
    }
  });

  test("disabled mode removes cloud artifacts and overrides application opt-in", async () => {
    const item = await fixture();
    await writeFile(
      item.environmentFile,
      stringify({ ...environment(), observability: { mode: "disabled" } }),
    );
    await writeFile(
      item.configFile,
      stringify({ ...config, observability: { enabled: true, metrics: { enabled: true } } }),
    );
    item.output = await generateDeployment({
      config: item.configFile,
      environment: item.environmentFile,
    });
    const cfg = parse(await readFile(join(item.output, "configs/zaytra.yml"), "utf8"));
    assert.deepEqual(cfg.observability, { enabled: false });
    await assert.rejects(stat(join(item.output, "configs/alloy-metrics.alloy")), {
      code: "ENOENT",
    });
    const app = await json(join(item.output, "swarm/application.generated.json"));
    assert.equal(app.services["gateway-admin"].environment.ZAYTRA_OBSERVABILITY_ENABLED, "false");
  });

  test("rejects unsafe cloud configuration before writing a bundle", () => {
    const mutations = [
      (e: any) => {
        e.images.runtime = "registry.example/zaytra:latest";
      },
      (e: any) => {
        e.images.traefik = "registry.example/traefik";
      },
      (e: any) => {
        e.observability.metrics.endpoint = "http://insecure.example";
      },
      (e: any) => {
        e.observability.logs.endpoint = "https://user:password@example.test";
      },
      (e: any) => {
        e.observability.sentry.tracesSampleRate = 1.1;
      },
      (e: any) => {
        e.observability.alloyImage = "grafana/alloy:latest";
      },
      (e: any) => {
        e.observability.nodeExporterImage = "prom/node-exporter:latest";
      },
      (e: any) => {
        e.observability.metrics.intervalSeconds = 0;
      },
      (e: any) => {
        e.env.ZAYTRA_COMMIT = "";
      },
      (e: any) => {
        e.env.ZAYTRA_ENVIRONMENT = 'prod"}';
      },
      (e: any) => {
        e.env.ZAYTRA_ENVIRONMENT = "development";
      },
      (e: any) => {
        e.env.SENTRY_ENABLED = "false";
      },
      (e: any) => {
        e.secrets.METRICS_TOKEN.consumers.push("runtime-api");
      },
      (e: any) => {
        e.secrets.CLOUD_SENTRY_DSN.consumers.pop();
      },
    ];
    for (const mutate of mutations) {
      const env = cloudEnvironment();
      mutate(env);
      assert.throws(() => readEnvironment(env));
    }
  });

  test("SC-dp8b the client project image runs the platform and migrations from node_modules", () => {
    const { app, migration } = swarm(readEnvironment(environment()), config, projectImageLayout);
    assert.deepEqual(app.services["runtime-api"].command, [
      "node",
      "node_modules/zaytra/dist/bootstrap/main.js",
    ]);
    assert.equal(
      app.services["runtime-api"].environment.ZAYTRA_PLATFORM_MANIFEST,
      "node_modules/zaytra/dist/platform.json",
    );
    assert.ok(
      app.services["gateway-admin"].command.includes(".zaytra/build/supergraph-admin.graphql"),
    );
    assert.deepEqual(migration.services.migration.command, [
      "node",
      "node_modules/@zaytra/cli/dist/cli.js",
      "db",
      "migrate",
    ]);
  });
  for (const [secrets, replicas] of [
    ["env", 1],
    ["infisical", 3],
  ] as const) {
    test(`SC-dp7a: generates a complete bundle for an existing Swarm (${secrets}, ${replicas})`, async () => {
      const { output, directory } = await generate(secrets, replicas);
      assert.equal(output, join(directory, "release"));
      for (const file of [
        "swarm/application.generated.json",
        "swarm/platform.generated.json",
        "swarm/migration.generated.json",
        "configs/zaytra.yml",
        "bindings/secrets.required.json",
        "bindings/configs.required.json",
      ]) {
        assert.ok((await stat(join(output, file))).isFile(), file);
      }
      const manifest = await json(join(output, "manifest.json"));
      const application = await json(join(output, "swarm/application.generated.json"));
      const requirements = await json(join(output, "requirements.json"));

      await assert.rejects(stat(join(output, "terraform")), { code: "ENOENT" });
      await assert.rejects(stat(join(output, "bootstrap")), { code: "ENOENT" });
      assert.equal(manifest.recommendation, undefined);
      assert.deepEqual(requirements.tools, ["docker CLI"]);
      assert.equal(application.services["runtime-api"].deploy.replicas, replicas);
      assert.equal(
        application.services["runtime-api"].networks.internal.aliases.includes("zaytra-iam"),
        true,
      );
      assert.equal(application.services["runtime-api"].environment.DATABASE_PASSWORD, undefined);
      assert.ok(requirements.environment.includes("CLOUDFLARE_TUNNEL_TOKEN"));
      assert.equal(requirements.environment.includes("INFISICAL_TOKEN"), secrets === "infisical");
      assert.equal(requirements.environment.includes("TEST_DATABASE_PASSWORD"), secrets === "env");

      for (const [name, expectedHash] of Object.entries(manifest.files) as Array<
        [string, string]
      >) {
        const content = await readFile(join(output, name));
        assert.equal(createHash("sha256").update(content).digest("hex"), expectedHash, name);
        assert.equal((await stat(join(output, name))).mode & 0o777, 0o600, name);
      }
      await assert.rejects(stat(join(output, "runner/deploy.mjs")), { code: "ENOENT" });
      await assert.rejects(stat(join(output, "runner/github-actions.yml")), { code: "ENOENT" });
      await execFileAsync(process.execPath, ["--check", join(output, "runtime/launch.cjs")]);
    });
  }

  test("SC-dp7d: the bundle names the source and the consumers of a password, not its value", async () => {
    const value = "do-not-write-this-password";
    process.env.TEST_DATABASE_PASSWORD = value;
    try {
      const { output } = await generate();
      const { secrets } = await json(join(output, "bindings/secrets.required.json"));
      const password = secrets.find((secret: any) => secret.key === "DATABASE_PASSWORD");
      assert.deepEqual([...password.consumers].sort(), ["migration", "runtime-api"]);
      assert.ok(JSON.stringify(password).includes("TEST_DATABASE_PASSWORD"));

      const mounted: string[] = [];
      for (const stack of ["application", "platform", "migration"]) {
        const document = await json(join(output, `swarm/${stack}.generated.json`));
        for (const [name, service] of Object.entries(document.services) as [string, any][]) {
          for (const mount of service.secrets ?? []) {
            if (document.secrets[mount.source].name === password.name) {
              mounted.push(name);
            }
          }
        }
      }
      assert.deepEqual(mounted.sort(), ["migration", "runtime-api"]);
      for (const file of await readdir(output, { recursive: true, withFileTypes: true })) {
        if (file.isFile()) {
          const content = await readFile(join(file.parentPath, file.name), "utf8");
          assert.ok(!content.includes(value), file.name);
        }
      }
    } finally {
      delete process.env.TEST_DATABASE_PASSWORD;
    }
  });

  test("SC-dp7j: the requirements name the stacks, networks and node label that the bundle uses", async () => {
    const item = await fixture();
    await writeFile(item.environmentFile, stringify(cloudEnvironment()));
    const output = await generateDeployment({
      config: item.configFile,
      environment: item.environmentFile,
    });
    const requirements = await json(join(output, "requirements.json"));
    assert.deepEqual(requirements.stacks.names, (await json(join(output, "manifest.json"))).stacks);
    const [[label, value]] = Object.entries(requirements.nodeLabels) as [[string, string]];
    const required = requirements.networks.map((network: any) => network.name);
    const constraints = new Set<string>();
    for (const file of Object.values(requirements.stacks.files) as string[]) {
      const document = await json(join(output, file));
      const external = (Object.values(document.networks) as any[]).filter((n) => n.external);
      assert.ok(external.length > 0, file);
      for (const network of external) {
        assert.ok(required.includes(network.name), `${file}: ${network.name}`);
      }
      for (const service of Object.values(document.services) as any[]) {
        for (const constraint of service.deploy.placement?.constraints ?? []) {
          constraints.add(constraint);
        }
      }
    }
    assert.deepEqual([...constraints], [`node.labels.${label} == ${value}`]);
  });

  test("runtimeNodes pins each runtime to its own node", async () => {
    const item = await fixture();
    const profile: any = environment();
    profile.cluster = { runtimeNodes: ["api"] };
    await writeFile(item.environmentFile, stringify(profile));
    item.output = await generateDeployment({
      config: item.configFile,
      environment: item.environmentFile,
    });
    const application = await json(join(item.output, "swarm/application.generated.json"));
    const requirements = await json(join(item.output, "requirements.json"));
    assert.deepEqual(application.services["runtime-api"].deploy.placement.constraints, [
      "node.labels.zaytra.runtime == api",
    ]);
    assert.deepEqual(requirements.runtimeNodes["zaytra-stage-1-api"].labels, {
      "zaytra.environment": "stage-1",
      "zaytra.runtime": "api",
    });
    profile.cluster = { runtimeNodes: ["api", "other"] };
    assert.throws(() => readEnvironment(profile), /runtimeNodes/);
  });

  test("SC-dp7c preserves Swarm overrides and rejects other files", async () => {
    const item = await fixture();
    const overrides = join(item.directory, "overrides");
    const swarmOverride = "services:\n  runtime-api:\n    deploy:\n      replicas: 2\n";
    await mkdir(join(overrides, "swarm"), { recursive: true });
    await writeFile(join(overrides, "swarm/application.override.yml"), swarmOverride);

    const previous = process.cwd();
    process.chdir(repositoryRoot);
    try {
      item.output = await generateDeployment({
        config: item.configFile,
        environment: item.environmentFile,
        overrides,
      });
    } finally {
      process.chdir(previous);
    }

    assert.equal(
      await readFile(join(item.output, "swarm/application.override.yml"), "utf8"),
      swarmOverride,
    );

    await mkdir(join(overrides, "terraform"), { recursive: true });
    await writeFile(join(overrides, "terraform/override.tf"), "# unsupported\n");
    await assert.rejects(
      generateDeployment({
        config: item.configFile,
        environment: item.environmentFile,
        overrides,
      }),
      /Unsupported override terraform\/override.tf/,
    );
  });

  async function shippedExample(directory: string) {
    const example = await readFile(
      join(repositoryRoot, "deploy/framework/examples/stage.yml"),
      "utf8",
    );
    const filled = example
      .replace("REPLACE_WITH_VERSION", "1.0.0")
      .replace("REPLACE_WITH_RELEASE_VERSION", "1.0.0")
      .replace("REPLACE_WITH_GIT_SHA", "abc1234")
      .replace("REPLACE_WITH_INFISICAL_PROJECT_ID", "test-project");
    const environmentFile = join(directory, "stage.yml");
    await writeFile(environmentFile, filled);
    return { environmentFile, configFile: join(repositoryRoot, "deploy/runtime/config.yaml") };
  }

  async function generateShipped() {
    const directory = await mkdtemp(join(tmpdir(), "zaytra-deploy-shipped-"));
    temporaryDirectories.push(directory);
    const { environmentFile, configFile } = await shippedExample(directory);
    const output = await generateDeployment({ config: configFile, environment: environmentFile });
    return { directory, environmentFile, configFile, output };
  }

  test("SC-dp7f: the documented pair config.yaml and examples/stage.yml yields a complete bundle", async () => {
    const { output } = await generateShipped();
    const manifest = await json(join(output, "manifest.json"));
    const application = await json(join(output, "swarm/application.generated.json"));
    const routes = parse(await readFile(join(output, "configs/routes.yml"), "utf8"));
    const cfg = parse(await readFile(join(output, "configs/zaytra.yml"), "utf8"));
    // Merge keys of the production config must be resolved the same way the runtime reads them.
    assert.deepEqual(cfg.runtimes["aggregate-workers"].roles, ["worker"]);
    assert.equal(cfg.runtimes["aggregate-workers"].health_port, 8081);
    assert.equal(JSON.stringify(cfg).includes("<<"), false);
    assert.equal(manifest.inputs.supergraphVerified, true);
    assert.deepEqual(application.services.admin.command, [
      "node",
      "packages/zaytra/dist/admin-shell/server.js",
    ]);
    assert.equal(application.services.admin.environment.PORT, "3000");
    assert.equal(
      application.services.admin.environment.CONFIG_FILE,
      "/app/deploy-config/config.yaml",
    );
    assert.equal(application.services.admin.environment.ZAYTRA_SENTRY_DSN_SECRET, "SENTRY_DSN");
    assert.deepEqual(application.services.admin.secrets, [
      { source: "ADMIN_AUTH_CLIENT_SECRET", target: "ADMIN_AUTH_CLIENT_SECRET" },
      { source: "ADMIN_AUTH_COOKIE_KEYS", target: "ADMIN_AUTH_COOKIE_KEYS" },
      { source: "SENTRY_DSN", target: "SENTRY_DSN" },
    ]);
    assert.equal(routes.http.routers["admin-ui"].service, "admin-ui");
    assert.equal(routes.http.routers["admin-same-origin"].service, "admin-same-origin");
    assert.deepEqual(manifest.stacks, {
      application: "zaytra-stage-app",
      platform: "zaytra-stage-platform",
      migration: "zaytra-stage-migration",
    });
  });

  test("SC-dp7h stack files declare every config and secret they reference", async () => {
    const { output } = await generateShipped();
    const contracts = {
      configs: await json(join(output, "bindings/configs.required.json")),
      secrets: await json(join(output, "bindings/secrets.required.json")),
    };
    for (const stack of ["application", "platform", "migration"]) {
      const document = await json(join(output, `swarm/${stack}.generated.json`));
      for (const service of Object.values(document.services) as any[]) {
        for (const mount of service.configs ?? []) {
          const declaration = document.configs[mount.source];
          assert.ok(declaration, `${stack}: config ${mount.source} is not declared`);
          assert.ok(declaration.name.startsWith("zaytra-stage-"));
          await stat(join(output, "swarm", declaration.file));
        }
        for (const mount of service.secrets ?? []) {
          const declaration = document.secrets[mount.source];
          assert.ok(declaration, `${stack}: secret ${mount.source} is not declared`);
          assert.equal(declaration.external, true);
        }
      }
    }
    // Each consumer from the binding gets the secret file that the launcher reads.
    const application = await json(join(output, "swarm/application.generated.json"));
    const pgpassword = contracts.secrets.secrets.find((s: any) => s.key === "PGPASSWORD");
    assert.equal(pgpassword.mountPath, "/run/secrets/PGPASSWORD");
    assert.equal(pgpassword.name, "zaytra-stage-pgpassword-v1");
    for (const consumer of pgpassword.consumers.filter((name: string) => name !== "migration")) {
      assert.ok(
        application.services[consumer].secrets.some((s: any) => s.source === "PGPASSWORD"),
        consumer,
      );
    }
    assert.ok(contracts.configs.configs.every((c: any) => /-[0-9a-f]{12}$/.test(c.name)));
    // Secret values do not end up in any contract artifact.
    assert.doesNotMatch(JSON.stringify(contracts), /BEGIN [A-Z ]*PRIVATE KEY|password=/);
  });

  test("a single secret can be rotated without replacing the others and tunnel", async () => {
    const item = await fixture("infisical");
    const profile: any = environment("infisical");
    profile.secrets.DATABASE_PASSWORD.version = "v2";
    await writeFile(item.environmentFile, stringify(profile));
    item.output = await generateDeployment({
      config: item.configFile,
      environment: item.environmentFile,
    });
    const secrets = await json(join(item.output, "bindings/secrets.required.json"));
    const byKey = Object.fromEntries(secrets.secrets.map((secret: any) => [secret.key, secret]));
    assert.equal(byKey.DATABASE_PASSWORD.name, "zaytra-secrets-1-database-password-v2");
    assert.equal(byKey.tunnel.name, "zaytra-secrets-1-tunnel-v1");
  });

  test("the tunnel connector gets the token from the executor's environment and survives node loss", async () => {
    const { output } = await generateShipped();
    const platform = await json(join(output, "swarm/platform.generated.json"));
    const secrets = await json(join(output, "bindings/secrets.required.json"));
    const requirements = await json(join(output, "requirements.json"));
    const tunnel = secrets.secrets.find((s: any) => s.key === "tunnel");
    assert.equal(tunnel.source, "env");
    assert.equal(tunnel.storageKey, "CLOUDFLARE_TUNNEL_TOKEN");
    assert.equal(platform.secrets.tunnel.name, tunnel.name);
    assert.ok(requirements.environment.includes("CLOUDFLARE_TUNNEL_TOKEN"));
    assert.ok(
      requirements.bootstrap.some((step: string) => step.includes("CLOUDFLARE_TUNNEL_TOKEN")),
    );
    const cloudflared = platform.services.cloudflared;
    assert.equal(cloudflared.deploy.placement.max_replicas_per_node, 1);
    assert.equal(cloudflared.deploy.update_config.order, "start-first");
    assert.deepEqual(cloudflared.healthcheck.test.slice(-2), ["127.0.0.1:2000", "ready"]);
    assert.ok(cloudflared.command.includes("127.0.0.1:2000"));
  });

  test("SC-dp7h literal $ survive docker stack deploy interpolation", async () => {
    const { output } = await generateShipped();
    const platform = await readFile(join(output, "swarm/platform.generated.json"), "utf8");
    assert.match(platform, /\$\$status/);
    for (const stack of ["application", "platform", "migration"]) {
      const content = await readFile(join(output, `swarm/${stack}.generated.json`), "utf8");
      assert.doesNotMatch(content.replaceAll("$$", ""), /\$/, stack);
    }
  });

  test("SC-dp7h docker accepts the generated stacks without external substitutions", async (t) => {
    try {
      await execFileAsync("docker", ["compose", "version"]);
    } catch {
      t.skip("docker CLI is unavailable");
      return;
    }
    const { output } = await generateShipped();
    for (const stack of ["application", "platform", "migration"]) {
      const { stderr } = await execFileAsync("docker", [
        "compose",
        "-f",
        join(output, `swarm/${stack}.generated.json`),
        "--project-directory",
        join(output, "swarm"),
        "config",
      ]);
      assert.doesNotMatch(stderr, /variable is not set/, stack);
    }
  });

  test("SC-dp7k regenerating the same inputs matches byte for byte", async () => {
    const first = await generateShipped();
    const second = await generateShipped();
    const manifests = await Promise.all(
      [first, second].map(async (item) => await json(join(item.output, "manifest.json"))),
    );
    assert.deepEqual(manifests[0].files, manifests[1].files);
    const { stdout } = await execFileAsync("git", ["rev-parse", "HEAD"], { cwd: repositoryRoot });
    assert.equal(manifests[0].repository.commit, stdout.trim());
    for (const [input, file] of [
      ["config", first.configFile],
      ["environment", first.environmentFile],
    ] as const) {
      const checksum = createHash("sha256")
        .update(await readFile(file))
        .digest("hex");
      assert.equal(manifests[0].inputs[input].sha256, checksum, input);
    }
  });

  test("the profile rejects unknown keys and stack variables", () => {
    const mutations = [
      (e: any) => {
        e.runtimeRequirement = e.runtimeRequirements;
      },
      (e: any) => {
        e.cluster = { runtimeNode: ["api"] };
      },
      (e: any) => {
        e.infrastructure = { provider: "hetzner" };
      },
      (e: any) => {
        e.env.TUNNEL_POD_CIDR = "10.90.0.0/16";
      },
      (e: any) => {
        e.env.CONFIG_FILE = "config.local.yml";
      },
      (e: any) => {
        e.env.ZAYTRA_RUNTIME = "api";
      },
      (e: any) => {
        delete e.secretsVersion;
      },
      (e: any) => {
        delete e.migrationRequirement;
      },
      (e: any) => {
        e.secretsVersion = "Version 1";
      },
    ];
    for (const mutate of mutations) {
      const env = environment();
      mutate(env);
      assert.throws(() => readEnvironment(env), /failed validation/);
    }
    // The message lists all profile violations, not just the first one.
    const broken: any = environment();
    broken.env.CONFIG_FILE = "config.local.yml";
    broken.images.runtime = "registry.example/zaytra:latest";
    assert.throws(
      () => readEnvironment(broken),
      (error: Error) => {
        assert.match(error.message, /CONFIG_FILE/);
        assert.match(error.message, /images\.runtime/);
        return true;
      },
    );
  });

  test("SC-dp7g a profile with an unknown section and a stack variable writes nothing", async () => {
    const item = await fixture();
    const profile: any = environment();
    profile.runtimeRequirement = {};
    profile.env.CONFIG_FILE = "config.local.yml";
    await writeFile(item.environmentFile, stringify(profile));
    await assert.rejects(
      generateDeployment({ config: item.configFile, environment: item.environmentFile }),
      (error: Error) => {
        assert.match(error.message, /runtimeRequirement"/);
        assert.match(error.message, /CONFIG_FILE/);
        return true;
      },
    );
    await assert.rejects(stat(join(item.directory, "release")), { code: "ENOENT" });
  });

  test("SC-dp7i a changed application configuration gets a new config name", async () => {
    const item = await fixture();
    const names = async () => {
      const output = await generateDeployment({
        config: item.configFile,
        environment: item.environmentFile,
      });
      const { configs } = await json(join(output, "swarm/application.generated.json"));
      return Object.values(configs).map(({ name }: any) => name as string);
    };
    const before = await names();
    assert.deepEqual(await names(), before);
    await writeFile(item.configFile, configYaml.replace("health_port: 8081", "health_port: 8082"));
    const changed = (await names()).filter((name) => !before.includes(name));
    assert.ok(changed.length > 0);
  });

  /** Generates from the default fixture after changing its profile. */
  async function generateWith(mutate: (profile: any) => void) {
    const item = await fixture();
    const profile: any = environment();
    mutate(profile);
    await writeFile(item.environmentFile, stringify(profile));
    return generateDeployment({ config: item.configFile, environment: item.environmentFile });
  }

  test("SC-dp9a requires the IAM root keys in every runtime that hosts IAM", async () => {
    await assert.rejects(
      generateWith((e) => delete e.secrets.IAM_APPLICATION_AUTH_ROOT_KEYS),
      /bind the secret IAM_APPLICATION_AUTH_ROOT_KEYS/,
    );
    await assert.rejects(
      generateWith((e) => (e.secrets.IAM_APPLICATION_AUTH_ROOT_KEYS.consumers = ["alloy-x"])),
      /unknown consumer alloy-x/,
    );
    for (const version of [undefined, "0", "next"]) {
      await assert.rejects(
        generateWith((e) => {
          if (version === undefined) {
            delete e.env.IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION;
          } else {
            e.env.IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION = version;
          }
        }),
        /IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION/,
      );
    }
    await assert.rejects(
      generateWith((e) => {
        delete e.secrets.IAM_APPLICATION_AUTH_ROOT_KEYS;
        e.env.IAM_APPLICATION_AUTH_ROOT_KEYS = "{}";
      }),
      /must be bound in secrets/,
    );
  });

  test("SC-dp9b rejects a missing consumer and one that does not use the secret", async () => {
    await assert.rejects(
      generateWith((e) => e.secrets.DATABASE_PASSWORD.consumers.shift()),
      /DATABASE_PASSWORD in runtime-api: add this consumer/,
    );
    for (const [key, consumer] of [
      ["DATABASE_PASSWORD", "gateway-admin"],
      ["IAM_APPLICATION_AUTH_ROOT_KEYS", "gateway-admin"],
      ["IAM_APPLICATION_AUTH_ROOT_KEYS", "migration"],
      ["APPS_SECRET_MASTER_KEY", "runtime-api"],
      ["PROJECT_KEY", "migration"],
    ] as const) {
      await assert.rejects(
        generateWith((e) => {
          e.secrets[key] ??= { source: "env", key, consumers: [] };
          e.secrets[key].consumers.push(consumer);
        }),
        new RegExp(`${consumer} does not use ${key}`),
      );
    }
    // A secret that code reads from the environment must reach every process that reads it.
    for (const [key, consumer, missing] of [
      ["OPS_AUTH_CLIENT_SECRET", "admin", "runtime-api"],
      ["OPS_GATEWAY_TOKEN", "runtime-api", "admin"],
    ] as const) {
      await assert.rejects(
        generateWith((e) => {
          e.secrets[key] = { source: "env", key, consumers: [consumer] };
        }),
        new RegExp(`${missing} reads ${key}: add this consumer`),
      );
    }
    // A project service may read a variable that the platform does not know.
    await generateWith(
      (e) => (e.secrets.PROJECT_KEY = { source: "env", key: "K", consumers: ["runtime-api"] }),
    );
  });

  test("SC-dp9b the shipped profile gives the gateway and the migration only their secrets", async () => {
    const { output } = await generateShipped();
    const { secrets } = await json(join(output, "bindings/secrets.required.json"));
    const of = (consumer: string) =>
      secrets
        .filter((secret: any) => secret.consumers.includes(consumer))
        .map((secret: any) => secret.key)
        .sort();
    assert.deepEqual(of("gateway-admin"), [
      "ADMIN_CONTEXT_PRIVATE_KEY",
      "ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN",
      "SENTRY_DSN",
    ]);
    assert.deepEqual(of("migration"), [
      "DATABASE_URL",
      "DBOS_DATABASE_URL",
      "PGPASSWORD",
      "SENTRY_DSN",
    ]);
    assert.ok(of("runtime-monolith").includes("IAM_APPLICATION_AUTH_ROOT_KEYS"));
  });

  test("rejects an unresolved config variable without leaving an output directory", async () => {
    const item = await fixture();
    await writeFile(item.configFile, stringify({ ...config, external: "${MISSING_BINDING}" }));
    const previous = process.cwd();
    process.chdir(repositoryRoot);
    try {
      await assert.rejects(
        generateDeployment({
          config: item.configFile,
          environment: item.environmentFile,
        }),
        /no env or secret binding for MISSING_BINDING/,
      );
    } finally {
      process.chdir(previous);
    }
    await assert.rejects(stat(join(item.directory, "release")), { code: "ENOENT" });
  });
});
