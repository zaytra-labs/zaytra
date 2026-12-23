import { assert, type CloudObservability, type Environment, type Json } from "./model.js";
import { environmentLabel, stackNames } from "./names.js";

const q = JSON.stringify;
export const isCloud = (
  env: Environment,
): env is Environment & { observability: CloudObservability } =>
  env.observability?.mode === "grafana-cloud";

export function configureObservability(env: Environment, config: Json): Record<string, string> {
  if (!env.observability) {
    return {};
  }
  if (!isCloud(env)) {
    config.observability = { enabled: false };
    return { ZAYTRA_OBSERVABILITY_ENABLED: "false", SENTRY_ENABLED: "false" };
  }
  const o = env.observability;
  for (const name of ["gateway-admin", "alloy-metrics", "alloy-logs"]) {
    assert(!config.runtimes[name], `Runtime name ${name} is reserved by the observability profile`);
  }
  config.global ??= {};
  config.global.environment = env.env.ZAYTRA_ENVIRONMENT!;
  config.observability = {
    enabled: true,
    detail: o.detail,
    metrics: { enabled: true },
    logging: { enabled: true, level: o.logs.level },
    collectors: { interval_ms: o.metrics.intervalSeconds * 1000, timeout_ms: 5000, concurrency: 1 },
    sentry: {
      enabled: true,
      dsn: "${" + o.sentry.dsnSecret + "}",
      errors: { enabled: true, sample_rate: o.sentry.errorsSampleRate },
      traces: { enabled: true, sample_rate: o.sentry.tracesSampleRate },
      expected_errors: o.sentry.captureExpectedErrors,
    },
  };
  for (const rt of Object.values(config.runtimes) as Json[]) {
    rt.health_host = "0.0.0.0";
    assert(
      Number.isInteger(rt.health_port ?? 8081) &&
        (rt.health_port ?? 8081) > 0 &&
        (rt.health_port ?? 8081) < 65536,
      "Invalid runtime health_port",
    );
  }
  return {
    ZAYTRA_OBSERVABILITY_ENABLED: "true",
    ZAYTRA_METRICS_ENABLED: "true",
    ZAYTRA_LOGGING_ENABLED: "true",
    ZAYTRA_LOG_LEVEL: o.logs.level,
    ZAYTRA_OBSERVABILITY_DETAIL: o.detail,
    SENTRY_ENABLED: "true",
    SENTRY_ERRORS_ENABLED: "true",
    SENTRY_TRACES_ENABLED: "true",
    SENTRY_ERRORS_SAMPLE_RATE: String(o.sentry.errorsSampleRate),
    SENTRY_TRACES_SAMPLE_RATE: String(o.sentry.tracesSampleRate),
    SENTRY_EXPECTED_ERRORS_ENABLED: String(o.sentry.captureExpectedErrors),
    // Launcher reads this binding into SENTRY_DSN; the service spec never contains its value.
    ZAYTRA_SENTRY_DSN_SECRET: o.sentry.dsnSecret,
  };
}

export function attachObservability(env: Environment, platform: Json, app: Json, migration: Json) {
  if (!isCloud(env)) {
    return;
  }
  const o = env.observability;
  platform.networks.internal = app.networks.internal;
  platform.volumes = { "alloy-metrics-data": {}, "alloy-logs-data": {} };
  const collector = (name: string, global: boolean) => ({
    image: o.alloyImage,
    command: [
      "run",
      "--server.http.listen-addr=0.0.0.0:12345",
      "--storage.path=/var/lib/alloy/data",
      "--disable-reporting",
      `/etc/alloy/${name}.alloy`,
    ],
    user: "0:0",
    environment: { ZAYTRA_NODE: "{{.Node.Hostname}}" },
    networks: ["internal"],
    configs: [{ source: name, target: `/etc/alloy/${name}.alloy` }],
    volumes: [
      { type: "volume", source: `${name}-data`, target: "/var/lib/alloy/data" },
      ...(global
        ? [
            {
              type: "bind",
              source: "/var/lib/docker/containers",
              target: "/var/lib/docker/containers",
              read_only: true,
            },
          ]
        : []),
    ],
    stop_grace_period: "30s",
    healthcheck: {
      test: [
        "CMD",
        "/bin/bash",
        "-ec",
        "exec 3<>/dev/tcp/127.0.0.1/12345; printf 'GET /-/ready HTTP/1.0\\r\\nHost: localhost\\r\\n\\r\\n' >&3; read -r status <&3; [[ $status == *' 200 '* ]]",
      ],
      interval: "10s",
      timeout: "5s",
      retries: 6,
      start_period: "30s",
    },
    deploy: {
      ...(global ? { mode: "global" } : { replicas: 1 }),
      resources: {
        reservations: { cpus: global ? "0.1" : "0.25", memory: global ? "256M" : "512M" },
        limits: { cpus: "1", memory: "1024M" },
      },
      placement: { constraints: [`node.labels.${environmentLabel} == ${env.name}`] },
      update_config: { parallelism: 1, order: "stop-first", failure_action: "pause" },
      restart_policy: { condition: "on-failure", delay: "5s" },
    },
    logging: { driver: "json-file", options: { "max-size": "10m", "max-file": "3" } },
  });
  platform.services["alloy-metrics"] = collector("alloy-metrics", false);
  platform.services["alloy-logs"] = collector("alloy-logs", true);
  // Only collectors share this network. Never expose the Docker API over HTTP.
  platform.networks.monitoring = { driver: "overlay", driver_opts: { encrypted: "" } };
  platform.services["alloy-metrics"].networks.push("monitoring");
  const infra = {
    networks: ["monitoring"],
    read_only: true,
    cap_drop: ["ALL"],
    deploy: {
      mode: "global",
      placement: { constraints: [`node.labels.${environmentLabel} == ${env.name}`] },
      resources: {
        reservations: { cpus: "0.1", memory: "128M" },
        limits: { cpus: "0.5", memory: "256M" },
      },
      update_config: { parallelism: 1, order: "stop-first", failure_action: "pause" },
      restart_policy: { condition: "on-failure", delay: "5s" },
    },
  };
  platform.services["node-exporter"] = {
    ...structuredClone(infra),
    image: o.nodeExporterImage,
    hostname: "{{.Node.Hostname}}",
    user: "65534:65534",
    command: [
      "--path.rootfs=/host",
      "--path.procfs=/host/proc",
      "--path.sysfs=/host/sys",
      "--collector.disable-defaults",
      ...[
        "cpu",
        "meminfo",
        "loadavg",
        "diskstats",
        "filesystem",
        "stat",
        "time",
        "vmstat",
        "pressure",
        "filefd",
        "uname",
      ].map((name) => `--collector.${name}`),
      "--collector.filesystem.mount-points-exclude=^/(dev|proc|sys|var/lib/docker/.+)($|/)",
      "--collector.filesystem.fs-types-exclude=^(autofs|binfmt_misc|bpf|cgroup2?|debugfs|devpts|devtmpfs|fusectl|hugetlbfs|mqueue|nsfs|overlay|proc|pstore|securityfs|squashfs|sysfs|tracefs)$",
    ],
    volumes: [
      {
        type: "bind",
        source: "/",
        target: "/host",
        read_only: true,
        bind: { propagation: "rslave" },
      },
    ],
  };
  platform.services["swarm-collector"] = {
    ...structuredClone(infra),
    image: env.images.runtime,
    entrypoint: ["node", "/etc/zaytra/swarm-collector.mjs"],
    command: [],
    user: "0:0",
    environment: {
      ZAYTRA_DEPLOYMENT: env.name,
      ZAYTRA_NODE: "{{.Node.Hostname}}",
      ZAYTRA_NODE_ID: "{{.Node.ID}}",
    },
    configs: [{ source: "swarm-collector", target: "/etc/zaytra/swarm-collector.mjs" }],
    volumes: [
      {
        type: "bind",
        source: "/var/run/docker.sock",
        target: "/var/run/docker.sock",
        read_only: true,
      },
    ],
    healthcheck: {
      test: [
        "CMD",
        "node",
        "-e",
        "fetch('http://127.0.0.1:9323/ready').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))",
      ],
      interval: "30s",
      timeout: "5s",
      retries: 3,
      start_period: "10s",
    },
  };
  platform.services["swarm-collector"].deploy.resources = {
    reservations: { cpus: "0.1", memory: "256M" },
    limits: { cpus: "1", memory: "512M" },
  };
  for (const stack of [app, migration, platform]) {
    for (const [name, service] of Object.entries(stack.services) as [string, Json][]) {
      if (name.startsWith("alloy-")) {
        continue;
      }
      service.labels = {
        ...service.labels,
        [environmentLabel]: env.name,
        "zaytra.runtime": name,
      };
      service.logging = {
        driver: "json-file",
        options: {
          "max-size": "20m",
          "max-file": "5",
          labels: `${environmentLabel},zaytra.runtime`,
        },
      };
    }
  }
}

function discovery(
  name: string,
  dns: string,
  port: number,
  interval: number,
  sampleLimit: number,
  labels: Record<string, string>,
): string {
  return `
discovery.dns ${q(name)} {
  names = [${q(dns)}]
  type = "A"
  port = ${port}
  refresh_interval = "15s"
}
discovery.relabel ${q(name)} {
  targets = discovery.dns.${name}.targets
${Object.entries(labels)
  .map(
    ([key, value]) => `  rule {
    target_label = ${q(key)}
    replacement = ${q(value)}
  }`,
  )
  .join("\n")}
}
prometheus.scrape ${q(name)} {
  targets = discovery.relabel.${name}.output
  job_name = ${q(`zaytra/${name}`)}
  scrape_interval = "${interval}s"
  scrape_timeout = "10s"
  sample_limit = ${sampleLimit}
  honor_labels = false
  forward_to = [prometheus.remote_write.cloud.receiver]
}
`;
}

export function alloyFiles(env: Environment, config: Json): Record<string, string> {
  if (!isCloud(env)) {
    return {};
  }
  const o = env.observability;
  const environment = env.env.ZAYTRA_ENVIRONMENT ?? env.name;
  const labels = { environment, cluster: o.cluster };
  const common = 'logging {\n  level = "info"\n  format = "json"\n}\n';
  let metrics =
    common +
    `
prometheus.remote_write "cloud" {
  endpoint {
    url = ${q(o.metrics.endpoint)}
    basic_auth {
      username = ${q(o.metrics.username)}
      password_file = "/run/secrets/${o.metrics.tokenSecret}"
    }
    queue_config {
      capacity = 10000
      max_shards = 4
      max_samples_per_send = 2000
      retry_on_http_429 = true
      sample_age_limit = "2h"
    }
  }
  wal {
    truncate_frequency = "30m"
    min_keepalive_time = "5m"
    max_keepalive_time = "2h"
  }
}
`;
  for (const [name, rt] of Object.entries(config.runtimes) as [string, Json][]) {
    metrics += discovery(
      `runtime_${name.replaceAll("-", "_")}`,
      `tasks.${stackNames(env).application}_runtime-${name}`,
      rt.health_port ?? 8081,
      o.metrics.intervalSeconds,
      o.metrics.sampleLimit,
      { ...labels, runtime: name },
    );
  }
  for (const surface of ["admin"]) {
    metrics += discovery(
      `gateway_${surface}`,
      `tasks.${stackNames(env).application}_gateway-${surface}`,
      4101,
      o.metrics.intervalSeconds,
      o.metrics.sampleLimit,
      { ...labels, runtime: `gateway-${surface}`, target_surface: surface },
    );
  }
  for (const name of ["alloy-metrics", "alloy-logs"]) {
    metrics += discovery(
      name.replaceAll("-", "_"),
      `tasks.${stackNames(env).platform}_${name}`,
      12345,
      o.metrics.intervalSeconds,
      o.metrics.sampleLimit,
      { ...labels, runtime: name },
    );
  }
  for (const [name, port] of [
    ["node-exporter", 9100],
    ["swarm-collector", 9323],
  ] as const) {
    metrics += discovery(
      name.replaceAll("-", "_"),
      `tasks.${stackNames(env).platform}_${name}`,
      port,
      o.metrics.intervalSeconds,
      o.metrics.sampleLimit,
      { ...labels, runtime: name },
    );
  }
  const logs =
    common +
    `
local.file_match "docker" {
  path_targets = [{__path__ = "/var/lib/docker/containers/*/*-json.log"}]
  sync_period = "10s"
}
loki.source.file "docker" {
  targets = local.file_match.docker.targets
  forward_to = [loki.process.zaytra.receiver]
}
loki.process "zaytra" {
  stage.json {
    expressions = { runtime = "attrs.\\"zaytra.runtime\\"", deployment = "attrs.\\"zaytra.environment\\"" }
  }
  stage.labels {
    values = { deployment = "" }
  }
  stage.match {
    selector = ${q(`{deployment!="${env.name}"}`)}
    action = "drop"
    drop_counter_reason = "outside_deployment"
  }
  stage.docker {}
  // Non-JSON stderr (Node crash output, third-party stacks) arrives line by line from Docker;
  // continuation lines start with whitespace and are joined to the preceding entry.
  stage.multiline {
    firstline = "^\\\\S"
    max_wait_time = "3s"
    max_lines = 200
  }
  stage.static_labels {
    values = { environment = ${q(environment)}, cluster = ${q(o.cluster)}, node = sys.env("ZAYTRA_NODE") }
  }
  stage.labels {
    values = { runtime = "" }
  }
  stage.label_drop {
    values = ["filename", "deployment"]
  }
  stage.drop {
    longer_than = "${o.logs.maxLineBytes}B"
    drop_counter_reason = "line_too_long"
  }
  stage.limit {
    rate = ${o.logs.rate}
    burst = ${o.logs.burst}
    drop = true
  }
  stage.json {
    expressions = { level = "level", service = "service", trace_id = "trace_id", request_id = "request_id", workflow_id = "workflow_id", e2e_test = "e2e_test" }
  }
  stage.structured_metadata {
    values = { level = "", service = "", trace_id = "", request_id = "", workflow_id = "", e2e_test = "" }
  }
  forward_to = [loki.write.cloud.receiver]
}
loki.write "cloud" {
  endpoint {
    url = ${q(o.logs.endpoint)}
    basic_auth {
      username = ${q(o.logs.username)}
      password_file = "/run/secrets/${o.logs.tokenSecret}"
    }
    batch_wait = "1s"
    batch_size = "1MiB"
    min_backoff_period = "500ms"
    max_backoff_period = "30s"
    max_backoff_retries = 20
  }
}
`;
  return { "configs/alloy-metrics.alloy": metrics, "configs/alloy-logs.alloy": logs };
}
