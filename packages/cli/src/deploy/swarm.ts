import { assert, namePattern, type Environment, type Json, type Requirement } from "./model.js";
import { attachObservability, configureObservability, isCloud } from "./observability.js";
import { networkNames, networkSubnets, stackNames } from "./names.js";

/** cloudflared metrics/ready endpoint: loopback only, metrics are not published externally. */
const cloudflaredMetrics = "127.0.0.1:2000";
/**
 * Paths inside the image relative to `/app`. The platform runs from the built `zaytra` package
 * (bootstrap, gateway, admin shell), migrations from the CLI. In the monorepo image packages live in
 * `packages/`, in the client project image in `node_modules/`. In both images the supergraph is built by
 * `zaytra schema build --config` into `.zaytra/build/`.
 */
export interface ImageLayout {
  readonly zaytraDist: string;
  readonly cli: string;
}

export const frameworkImageLayout: ImageLayout = {
  zaytraDist: "packages/zaytra/dist",
  cli: "packages/cli/dist/cli.js",
};

export const projectImageLayout: ImageLayout = {
  zaytraDist: "node_modules/zaytra/dist",
  cli: "node_modules/@zaytra/cli/dist/cli.js",
};

export const supergraphImagePath = (surface: string) =>
  `.zaytra/build/supergraph-${surface}.graphql`;

export function resources(r: Requirement): Json {
  return {
    reservations: { cpus: String(r.cpu / 1000), memory: `${r.memoryMiB}M` },
    limits: { cpus: String(r.limitCpu / 1000), memory: `${r.limitMemoryMiB}M` },
  };
}

export function swarm(env: Environment, input: Json, layout: ImageLayout = frameworkImageLayout) {
  const zaytraDist = layout.zaytraDist;
  const config: Json = structuredClone(input);
  const runtimes = config.runtimes as Record<string, Json>;
  assert(runtimes && Object.keys(runtimes).length > 0, "The config must contain runtimes");
  const telemetryEnv = configureObservability(env, config);
  const owners = new Map<string, string>();
  for (const [name, rt] of Object.entries(runtimes)) {
    assert(namePattern.test(name), `Invalid runtime ${name}`);
    assert(env.runtimeRequirements[name], `Missing runtimeRequirements.${name}`);
    assert(
      Array.isArray(rt.roles) &&
        rt.roles.length > 0 &&
        rt.roles.every((r: string) => ["api", "worker", "scheduler"].includes(r)),
      `${name}: invalid roles`,
    );
    assert(Array.isArray(rt.services) && rt.services.length > 0, `${name}: services are required`);
    for (const service of rt.services) {
      assert(config.services?.[service], `Unknown service ${service}`);
    }
    delete rt.deployment;
    if (rt.roles.includes("api")) {
      const port = new URL(rt.broker?.base_url ?? "http://localhost:10000").port || "10000";
      rt.broker = { ...rt.broker, base_url: `http://runtime-${name}:${port}` };
      for (const service of rt.services) {
        assert(config.services?.[service], `Unknown service ${service}`);
        assert(!owners.has(service), `Multiple API owners of ${service}`);
        owners.set(service, name);
      }
    }
  }
  for (const name of Object.keys(env.runtimeRequirements)) {
    assert(runtimes[name], `Extra runtimeRequirements.${name}`);
  }
  for (const [name, svc] of Object.entries(config.services ?? {}) as Array<[string, Json]>) {
    if (svc.enabled !== false) {
      assert(owners.has(name), `No API owner of ${name}`);
    }
  }
  const app: Json = {
    version: "3.8",
    services: {},
    networks: {
      internal: { external: true, name: networkNames(env).internal },
      edge: { external: true, name: networkNames(env).edge },
    },
    configs: {},
    secrets: {},
  };
  const sharedEnv = {
    ZAYTRA_RUNTIME: Object.keys(runtimes)[0],
    TUNNEL_POD_CIDR: networkSubnets.edge,
    ...env.env,
    ...telemetryEnv,
    NODE_ENV: "production",
    CONFIG_FILE: "deploy-config/config.yaml",
    ZAYTRA_INSTANCE: "task-{{.Task.ID}}",
  };
  const service = (
    name: string,
    command: string[],
    req: Requirement,
    healthPort: number,
  ): Json => ({
    image: env.images.runtime,
    entrypoint: ["node", "/opt/zaytra/launch.cjs"],
    command,
    working_dir: "/app",
    environment: { ...sharedEnv, ZAYTRA_DEPLOY_SERVICE: name },
    configs: [
      { source: "zaytra", target: "/app/deploy-config/config.yaml" },
      { source: "launcher", target: "/opt/zaytra/launch.cjs" },
      { source: "bindings", target: "/opt/zaytra/bindings.json" },
    ],
    networks: { internal: {} },
    stop_grace_period: "120s",
    healthcheck: {
      test: [
        "CMD",
        "node",
        "-e",
        `fetch('http://127.0.0.1:${healthPort}/ready').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))`,
      ],
      interval: "10s",
      timeout: "5s",
      retries: 6,
      start_period: "90s",
    },
    deploy: {
      replicas: req.replicas,
      resources: resources(req),
      placement: req.spread ? { max_replicas_per_node: 1 } : {},
      update_config: {
        parallelism: 1,
        order: "stop-first",
        failure_action: "pause",
        monitor: "60s",
      },
      restart_policy: { condition: "on-failure", delay: "5s" },
    },
  });
  for (const [name, rt] of Object.entries(runtimes)) {
    const s = service(
      `runtime-${name}`,
      ["node", `${zaytraDist}/bootstrap/main.js`],
      env.runtimeRequirements[name],
      rt.health_port ?? 8081,
    );
    s.environment.ZAYTRA_RUNTIME = name;
    // Replacement tasks keep their replica slot, while the task ID changes on each restart.
    s.environment.ZAYTRA_EXECUTOR_SLOT = "{{.Task.Slot}}";
    s.environment.ZAYTRA_PLATFORM_MANIFEST = `${zaytraDist}/platform.json`;
    if (env.cluster.runtimeNodes) {
      s.deploy.replicas = 1;
      s.deploy.placement = { constraints: [`node.labels.zaytra.runtime == ${name}`] };
    }
    s.networks.internal.aliases = [
      `zaytra-${name}`,
      ...[...owners.entries()]
        .filter(([, owner]) => owner === name)
        .map(([svc]) => `zaytra-${svc}`),
    ];
    app.services[`runtime-${name}`] = s;
  }
  if (config.admin?.enabled) {
    const port = config.admin.server?.port ?? 3000;
    const s = service(
      "admin",
      ["node", `${zaytraDist}/admin-shell/server.js`],
      env.adminRequirement,
      port,
    );
    // The Next server does `chdir` into the shell directory; the shell reads zaytra.yml (`admin.*`, `observability.*`)
    // at startup by absolute path. The Sentry DSN arrives the same way as for other services:
    // launch.cjs moves the secret from `ZAYTRA_SENTRY_DSN_SECRET` to `SENTRY_DSN`, and zaytra.yml
    // substitutes it into `observability.sentry.dsn`.
    s.environment.CONFIG_FILE = "/app/deploy-config/config.yaml";
    s.environment.HOSTNAME = config.admin.server?.host ?? "0.0.0.0";
    s.environment.PORT = String(port);
    s.healthcheck.test = [
      "CMD",
      "node",
      "-e",
      `fetch('http://127.0.0.1:${port}/').then(r=>process.exit(r.status<500?0:1)).catch(()=>process.exit(1))`,
    ];
    app.services.admin = s;
  }
  for (const surface of ["admin"]) {
    const s = service(
      `gateway-${surface}`,
      [
        "node",
        "node_modules/@graphql-hive/gateway/dist/bin.js",
        "supergraph",
        supergraphImagePath(surface),
        "-p",
        "4001",
        "-c",
        `${zaytraDist}/gateway/gateway-${surface}.config.js`,
      ],
      env.gatewayRequirement,
      4101,
    );
    s.environment.ZAYTRA_ADMIN_HEALTH_PORT = "4101";
    s.environment.ZAYTRA_HEALTH_HOST = "0.0.0.0";
    s.configs.push({ source: "endpoints", target: "/opt/zaytra/endpoints.json" });
    s.networks.internal.aliases = ["zaytra"];
    app.services[`gateway-${surface}`] = s;
  }
  for (const route of env.routes) {
    const target = app.services[route.service];
    assert(target, `Route ${route.name}: no ${route.service}`);
    const runtimeName = route.service.replace(/^runtime-/, "");
    assert(
      !runtimes[runtimeName] || runtimes[runtimeName].roles.includes("api"),
      `Cannot publish worker ${route.service}`,
    );
    target.networks.edge = {};
  }
  const migration = service(
    "migration",
    ["node", layout.cli, "db", "migrate"],
    env.migrationRequirement,
    8081,
  );
  delete migration.healthcheck;
  migration.deploy = {
    replicas: 1,
    restart_policy: { condition: "none" },
    resources: resources(env.migrationRequirement),
  };
  const migrationStack = { ...structuredClone(app), services: { migration } };
  const consumers = new Set([
    ...Object.keys(app.services),
    "migration",
    ...(isCloud(env) ? ["alloy-metrics", "alloy-logs"] : []),
  ]);
  for (const [key, binding] of Object.entries(env.secrets)) {
    for (const consumer of binding.consumers) {
      assert(consumers.has(consumer), `${key}: unknown consumer ${consumer}`);
    }
  }
  const platform: Json = {
    version: "3.8",
    networks: { edge: app.networks.edge },
    secrets: {},
    configs: {},
    services: {
      traefik: {
        image: env.images.traefik,
        command: [
          "--entrypoints.web.address=:8080",
          "--providers.file.filename=/etc/traefik/routes.yml",
          "--api.dashboard=false",
          "--ping=true",
          "--ping.entrypoint=web",
        ],
        networks: ["edge"],
        configs: [{ source: "routes", target: "/etc/traefik/routes.yml" }],
        healthcheck: {
          test: [
            "CMD",
            "traefik",
            "healthcheck",
            "--ping",
            "--ping.entrypoint=web",
            "--entrypoints.web.address=:8080",
          ],
          interval: "10s",
          timeout: "5s",
          retries: 6,
        },
        deploy: {
          replicas: 2,
          resources: { reservations: { cpus: "0.25", memory: "256M" } },
          placement: { max_replicas_per_node: 1 },
          update_config: { parallelism: 1, order: "start-first", failure_action: "pause" },
          restart_policy: { condition: "on-failure", delay: "5s" },
        },
      },
      // Two connectors on different nodes: losing one node does not take down ingress.
      cloudflared: {
        image: env.images.cloudflared,
        command: [
          "tunnel",
          "--no-autoupdate",
          "--metrics",
          cloudflaredMetrics,
          "run",
          "--token-file",
          "/run/secrets/tunnel-token",
        ],
        networks: ["edge"],
        secrets: [{ source: "tunnel", target: "tunnel-token" }],
        // The image is distroless: /ready is checked by cloudflared itself; ready means an active connection to the edge.
        healthcheck: {
          test: ["CMD", "cloudflared", "tunnel", "--metrics", cloudflaredMetrics, "ready"],
          interval: "10s",
          timeout: "5s",
          retries: 6,
          start_period: "20s",
        },
        deploy: {
          replicas: 2,
          resources: { reservations: { cpus: "0.1", memory: "128M" } },
          placement: { max_replicas_per_node: 1 },
          update_config: { parallelism: 1, order: "start-first", failure_action: "pause" },
          restart_policy: { condition: "on-failure", delay: "5s" },
        },
      },
    },
  };
  attachObservability(env, platform, app, migrationStack);
  // File provider uses Swarm VIP DNS and avoids exposing the manager Docker API.
  const routes: Json = { http: { routers: {}, services: {} } };
  for (const r of env.routes) {
    routes.http.routers[r.name] = {
      rule: `Host(\`${r.hostname}\`) && PathPrefix(\`${r.pathPrefix}\`)`,
      entryPoints: ["web"],
      service: r.name,
    };
    routes.http.services[r.name] = {
      loadBalancer: {
        servers: [{ url: `http://${stackNames(env).application}_${r.service}:${r.port}` }],
      },
    };
  }
  return { app, platform, migration: migrationStack, config, routes };
}
