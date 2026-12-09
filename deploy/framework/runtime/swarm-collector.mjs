import { request, createServer } from "node:http";
import { pathToFileURL } from "node:url";

// The socket is root-equivalent even when mounted read-only. This process exposes
// metrics only; no request path, labels, credentials or Docker response is proxied.
export function dockerGet(path, signal, socketPath = "/var/run/docker.sock") {
  if (
    !/^\/(version|v1\.\d+\/(info|nodes|services|tasks|containers\/json|containers\/[a-f0-9]+\/(stats|json)))(\?|$)/.test(
      path,
    )
  )
    throw new Error("Unsupported Docker endpoint");
  return new Promise((resolve, reject) => {
    const req = request({ socketPath, path, method: "GET", signal }, (res) => {
      const chunks = [];
      let size = 0;
      res.on("data", (chunk) => {
        size += chunk.length;
        if (size > 16 * 1024 * 1024) req.destroy(new Error("Docker response limit"));
        else chunks.push(chunk);
      });
      res.on("error", reject);
      res.on("end", () => {
        if (res.statusCode !== 200) return reject(new Error(`Docker HTTP ${res.statusCode}`));
        try {
          resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
        } catch {
          reject(new Error("Invalid Docker JSON"));
        }
      });
    });
    req.setTimeout(3000, () => req.destroy(new Error("Docker request timeout")));
    req.on("error", reject);
    req.end();
  });
}

export function negotiateVersion(version) {
  const minor = (value) => (/^1\.\d+$/.test(value) ? Number(value.split(".")[1]) : NaN);
  const selected = Math.min(46, minor(version.ApiVersion));
  if (
    !Number.isFinite(selected) ||
    selected < 41 ||
    selected < minor(version.MinAPIVersion ?? "1.24")
  )
    throw new Error("Docker API 1.41–1.46 required");
  return `v1.${selected}`;
}

export function metricWriter(base = {}) {
  const lines = [],
    types = new Set();
  return {
    add(name, value, labels = {}, type = "gauge") {
      if (typeof value !== "number" || !Number.isFinite(value)) throw new Error(`Invalid ${name}`);
      if (!types.has(name)) {
        lines.push(
          `# HELP ${name} Zaytra Docker/Swarm ${name.replaceAll("_", " ")}.`,
          `# TYPE ${name} ${type}`,
        );
        types.add(name);
      }
      const escape = (v) =>
        String(v).replaceAll("\\", "\\\\").replaceAll("\n", "\\n").replaceAll('"', '\\"');
      const pairs = Object.entries({ ...base, ...labels }).map(([k, v]) => `${k}="${escape(v)}"`);
      lines.push(`${name}{${pairs.join(",")}} ${value}`);
    },
    text: () => lines.join("\n") + "\n",
  };
}

export function swarmMetrics(nodes, services, tasks, deployment, collectorNode) {
  const m = metricWriter({ collector_node: collectorNode });
  const managers = nodes.filter((n) => n.Spec.Role === "manager");
  // Quorum includes ALL managers, even those without the deployment label.
  m.add("zaytra_swarm_managers", managers.length);
  m.add(
    "zaytra_swarm_managers_reachable",
    managers.filter((n) => n.ManagerStatus?.Reachability === "reachable").length,
  );
  m.add("zaytra_swarm_leaders", managers.filter((n) => n.ManagerStatus?.Leader === true).length);
  for (const n of nodes.filter((n) => n.Spec.Labels?.["zaytra.environment"] === deployment)) {
    const labels = { node: n.Description.Hostname, node_id: n.ID };
    m.add("zaytra_swarm_node_ready", Number(n.Status.State === "ready"), labels);
    m.add("zaytra_swarm_node_active", Number(n.Spec.Availability === "active"), labels);
    m.add("zaytra_swarm_node_info", 1, {
      ...labels,
      role: n.Spec.Role,
      availability: n.Spec.Availability,
    });
  }
  for (const service of services) {
    if (
      ![`zaytra-${deployment}-app`, `zaytra-${deployment}-platform`].includes(
        service.Spec.Labels?.["com.docker.stack.namespace"],
      )
    )
      continue;
    const labels = { service: service.Spec.Name };
    // Engine status honours global placement constraints, drain and resource scheduling.
    if (!service.ServiceStatus) throw new Error("Missing Docker service status");
    m.add("zaytra_swarm_service_desired", service.ServiceStatus.DesiredTasks ?? 0, labels);
    m.add("zaytra_swarm_service_running", service.ServiceStatus.RunningTasks ?? 0, labels);
    m.add(
      "zaytra_swarm_service_update_blocked",
      Number(["paused", "rollback_paused"].includes(service.UpdateStatus?.State)),
      labels,
    );
    const serviceTasks = tasks.filter((t) => t.ServiceID === service.ID);
    m.add(
      "zaytra_swarm_service_pending",
      serviceTasks.filter(
        (t) =>
          t.DesiredState === "running" &&
          [
            "new",
            "allocated",
            "pending",
            "assigned",
            "accepted",
            "preparing",
            "ready",
            "starting",
          ].includes(t.Status.State),
      ).length,
      labels,
    );
    // Rolling window, not a counter: task history is garbage-collected by Swarm.
    const recent = serviceTasks.filter((t) => Date.parse(t.Status.Timestamp) > Date.now() - 600000);
    m.add(
      "zaytra_swarm_service_failures_recent",
      recent.filter((t) => ["failed", "rejected", "orphaned"].includes(t.Status.State)).length,
      labels,
    );
    const states = ["running", "pending", "failed", "rejected", "shutdown", "complete", "orphaned"];
    for (const state of states)
      m.add("zaytra_swarm_tasks", serviceTasks.filter((t) => t.Status.State === state).length, {
        ...labels,
        state,
      });
  }
  return m.text();
}

export function containerMetrics(containers, node) {
  const m = metricWriter({ node });
  for (const { container, stats, inspect } of containers) {
    const labels = {
      service: container.Labels["com.docker.swarm.service.name"],
      container: container.Id,
    };
    const add = (name, value, type = "gauge") =>
      m.add(`zaytra_container_${name}`, value, labels, type);
    add("running", Number(inspect.State.Running));
    add("unhealthy", Number(inspect.State.Health?.Status === "unhealthy"));
    add("oom_killed", Number(inspect.State.OOMKilled));
    add("restarts_total", inspect.RestartCount, "counter");
    // Stopped containers can return an empty stats document. Do not invent zeros.
    if (!inspect.State.Running) continue;
    add("cpu_seconds_total", stats.cpu_stats.cpu_usage.total_usage / 1e9, "counter");
    add("memory_usage_bytes", stats.memory_stats.usage);
    add("memory_limit_bytes", stats.memory_stats.limit);
    const cache =
      stats.memory_stats.stats?.inactive_file ?? stats.memory_stats.stats?.total_inactive_file ?? 0;
    add("memory_working_set_bytes", Math.max(0, stats.memory_stats.usage - cache));
    const throttling = stats.cpu_stats.throttling_data;
    if (throttling) {
      add("cpu_periods_total", throttling.periods, "counter");
      add("cpu_throttled_periods_total", throttling.throttled_periods, "counter");
    }
    for (const direction of ["rx", "tx"]) {
      const networks = Object.values(stats.networks ?? {});
      if (networks.length)
        add(
          `network_${direction}_bytes_total`,
          networks.reduce((sum, n) => sum + n[`${direction}_bytes`], 0),
          "counter",
        );
    }
    for (const operation of ["Read", "Write"]) {
      const entries = stats.blkio_stats?.io_service_bytes_recursive;
      if (Array.isArray(entries))
        add(
          `io_${operation.toLowerCase()}_bytes_total`,
          entries
            .filter((e) => e.op.toLowerCase() === operation.toLowerCase())
            .reduce((sum, e) => sum + e.value, 0),
          "counter",
        );
    }
  }
  return m.text();
}

async function mapBounded(items, fn) {
  let index = 0;
  const result = new Array(items.length);
  await Promise.all(
    Array.from({ length: Math.min(8, items.length) }, async () => {
      while (index < items.length) {
        const i = index++;
        result[i] = await fn(items[i]);
      }
    }),
  );
  return result;
}

export async function collect({ deployment, node, nodeId, get = dockerGet }) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 8000);
  const m = metricWriter({ node });
  let output = "";
  try {
    const api = negotiateVersion(await get("/version", controller.signal));
    const read = (path) => get(`/${api}/${path}`, controller.signal);
    const info = await read("info");
    m.add("zaytra_docker_engine_up", 1);
    m.add(
      "zaytra_swarm_local_active",
      Number(info.Swarm?.LocalNodeState === "active" && info.Swarm?.NodeID === nodeId),
    );
    m.add("zaytra_swarm_local_manager", Number(info.Swarm?.ControlAvailable === true));
    await Promise.all([
      (async () => {
        try {
          const filters = encodeURIComponent(
            JSON.stringify({ label: ["com.docker.swarm.service.name"] }),
          );
          const all = await read(`containers/json?all=true&filters=${filters}`);
          const containers = all.filter((c) =>
            [`zaytra-${deployment}-app`, `zaytra-${deployment}-platform`].includes(
              c.Labels?.["com.docker.stack.namespace"],
            ),
          );
          if (containers.length > 200) throw new Error("Container budget exceeded");
          const snapshots = await mapBounded(containers, async (container) => {
            const inspect = await read(`containers/${container.Id}/json`);
            const stats = inspect.State.Running
              ? await read(`containers/${container.Id}/stats?stream=false&one-shot=true`)
              : {};
            return { container, stats, inspect };
          });
          output += containerMetrics(snapshots, node);
          m.add("zaytra_container_collection_success", 1);
        } catch {
          m.add("zaytra_container_collection_success", 0);
        }
      })(),
      (async () => {
        if (!info.Swarm?.ControlAvailable) return;
        try {
          const [nodes, services, tasks] = await Promise.all([
            read("nodes"),
            read("services?status=true"),
            read("tasks"),
          ]);
          output += swarmMetrics(nodes, services, tasks, deployment, node);
          m.add("zaytra_swarm_collection_success", 1);
        } catch {
          m.add("zaytra_swarm_collection_success", 0);
        }
      })(),
    ]);
  } catch {
    m.add("zaytra_docker_engine_up", 0);
  } finally {
    clearTimeout(timer);
    controller.abort();
  }
  return output + m.text();
}

export function serve(options) {
  let pending;
  const server = createServer(async (req, res) => {
    if (req.method !== "GET") {
      res.writeHead(405).end();
      return;
    }
    if (req.url === "/ready") {
      res.writeHead(200).end("ready\n");
      return;
    }
    if (req.url !== "/metrics") {
      res.writeHead(404).end();
      return;
    }
    try {
      // Coalesce concurrent scrapes without retaining stale snapshots.
      pending ??= collect(options).finally(() => {
        pending = undefined;
      });
      const body = await pending;
      res.writeHead(200, { "Content-Type": "text/plain; version=0.0.4; charset=utf-8" }).end(body);
    } catch {
      res.writeHead(503).end("collection failed\n");
    }
  });
  server.requestTimeout = 10000;
  server.headersTimeout = 10000;
  server.maxConnections = 16;
  return server;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const {
    ZAYTRA_DEPLOYMENT: deployment,
    ZAYTRA_NODE: node,
    ZAYTRA_NODE_ID: nodeId,
  } = process.env;
  if (!deployment || !node || !nodeId) throw new Error("Collector identity required");
  const server = serve({ deployment, node, nodeId });
  server.listen(9323, "0.0.0.0");
  for (const signal of ["SIGTERM", "SIGINT"])
    process.on(signal, () => server.close(() => process.exit(0)));
}
