import assert from "node:assert/strict";
import { test } from "node:test";
import { pathToFileURL } from "node:url";
import { resolve } from "node:path";

const collector = await import(
  pathToFileURL(
    resolve(import.meta.dirname, "../../../../deploy/framework/runtime/swarm-collector.mjs"),
  ).href
);
const node = (id: string, role = "manager", deployment = "stage") => ({
  ID: id,
  Description: { Hostname: id },
  Spec: { Role: role, Availability: "active", Labels: { "zaytra.environment": deployment } },
  Status: { State: "ready" },
  ManagerStatus: { Reachability: "reachable", Leader: id === "a" },
});
const service = {
  ID: "svc",
  Spec: {
    Name: "zaytra-stage-app_runtime-api",
    Labels: { "com.docker.stack.namespace": "zaytra-stage-app" },
  },
  ServiceStatus: { DesiredTasks: 3, RunningTasks: 1 },
  UpdateStatus: { State: "paused" },
};

test("SC-smw1: manager snapshots include full quorum and scope workloads to deployment", () => {
  const text = collector.swarmMetrics(
    [node("a"), node("b"), node("c", "manager", "other")],
    [
      service,
      {
        ...service,
        ID: "other",
        Spec: { ...service.Spec, Labels: { "com.docker.stack.namespace": "other" } },
      },
    ],
    [
      {
        ServiceID: "svc",
        DesiredState: "running",
        Status: { State: "pending", Timestamp: new Date().toISOString() },
      },
      {
        ServiceID: "svc",
        DesiredState: "shutdown",
        Status: { State: "failed", Timestamp: new Date().toISOString() },
      },
      {
        ServiceID: "svc",
        DesiredState: "shutdown",
        Status: { State: "failed", Timestamp: "2000-01-01T00:00:00Z" },
      },
    ],
    "stage",
    "a",
  );
  assert.match(text, /zaytra_swarm_managers\{collector_node="a"\} 3/);
  assert.match(text, /zaytra_swarm_service_desired\{[^\n]+\} 3/);
  assert.match(text, /zaytra_swarm_service_running\{[^\n]+\} 1/);
  assert.match(text, /zaytra_swarm_service_update_blocked\{[^\n]+\} 1/);
  assert.match(text, /zaytra_swarm_service_failures_recent\{[^\n]+\} 1/);
  assert.match(text, /zaytra_swarm_service_pending\{[^\n]+\} 1/);
  assert.doesNotMatch(text, /node="c"|service="other"/);
});

test("zero desired replicas are valid; missing service status fails closed", () => {
  assert.match(
    collector.swarmMetrics([], [{ ...service, ServiceStatus: {} }], [], "stage", "a"),
    /zaytra_swarm_service_desired\{[^\n]+\} 0/,
  );
  assert.throws(() =>
    collector.swarmMetrics([], [{ ...service, ServiceStatus: undefined }], [], "stage", "a"),
  );
  assert.equal(collector.negotiateVersion({ ApiVersion: "1.52", MinAPIVersion: "1.44" }), "v1.46");
  assert.throws(() => collector.negotiateVersion({ ApiVersion: "1.40" }));
  assert.throws(() => collector.negotiateVersion({ ApiVersion: "1.52", MinAPIVersion: "1.48" }));
});

const options = { deployment: "stage", node: "a", nodeId: "a" };
const fake =
  (manager: boolean, failures: string[] = []) =>
  async (path: string) => {
    if (failures.some((f) => path.includes(f))) {
      throw new Error("sensitive failure must never be exposed");
    }
    if (path === "/version") {
      return { ApiVersion: "1.46" };
    }
    if (path.endsWith("/info")) {
      return { Swarm: { LocalNodeState: "active", NodeID: "a", ControlAvailable: manager } };
    }
    if (path.endsWith("/nodes")) {
      return [node("a")];
    }
    if (path.includes("/services")) {
      return [service];
    }
    return [];
  };

test("SC-smw2: Docker errors never emit stale or healthy cluster snapshots", async () => {
  const healthy = await collector.collect({ ...options, get: fake(true) });
  assert.match(healthy, /zaytra_swarm_collection_success\{node="a"\} 1/);
  const failure = await collector.collect({ ...options, get: fake(true, ["/nodes"]) });
  assert.match(failure, /zaytra_swarm_collection_success\{node="a"\} 0/);
  assert.doesNotMatch(failure, /zaytra_swarm_service_desired|sensitive failure/);
  const engineFailure = await collector.collect({ ...options, get: fake(true, ["/info"]) });
  assert.match(engineFailure, /zaytra_docker_engine_up\{node="a"\} 0/);
  assert.doesNotMatch(engineFailure, /zaytra_swarm_managers/);
  const containerFailure = await collector.collect({
    ...options,
    get: fake(true, ["containers/json"]),
  });
  assert.match(containerFailure, /zaytra_container_collection_success\{node="a"\} 0/);
  assert.match(containerFailure, /zaytra_swarm_collection_success\{node="a"\} 1/);
});

test("workers do not query manager-only APIs", async () => {
  const text = await collector.collect({
    ...options,
    get: async (path: string) => {
      assert.doesNotMatch(path, /\/(nodes|services|tasks)/);
      return fake(false)(path);
    },
  });
  assert.match(text, /zaytra_swarm_local_manager\{node="a"\} 0/);
  assert.doesNotMatch(text, /zaytra_swarm_collection_success/);
});

test("container stats support cgroup v2 and exclude cache from working set", () => {
  const text = collector.containerMetrics(
    [
      {
        container: { Id: "abc", Labels: { "com.docker.swarm.service.name": "api" } },
        inspect: {
          State: { Running: true, OOMKilled: false, Health: { Status: "unhealthy" } },
          RestartCount: 2,
        },
        stats: {
          cpu_stats: {
            cpu_usage: { total_usage: 2500000000 },
            throttling_data: { periods: 100, throttled_periods: 25 },
          },
          memory_stats: { usage: 1000, limit: 2000, stats: { inactive_file: 200 } },
          networks: { eth0: { rx_bytes: 50, tx_bytes: 70 }, eth1: { rx_bytes: 10, tx_bytes: 20 } },
          blkio_stats: { io_service_bytes_recursive: [{ op: "read", value: 42 }] },
        },
      },
    ],
    "host",
  );
  assert.match(text, /zaytra_container_cpu_seconds_total\{[^\n]+\} 2.5/);
  assert.match(text, /zaytra_container_memory_working_set_bytes\{[^\n]+\} 800/);
  assert.match(text, /zaytra_container_network_rx_bytes_total\{[^\n]+\} 60/);
  assert.match(text, /zaytra_container_io_read_bytes_total\{[^\n]+\} 42/);
  assert.match(text, /zaytra_container_unhealthy\{[^\n]+\} 1/);
  assert.match(text, /# TYPE zaytra_container_cpu_seconds_total counter/);
});

test("Prometheus labels escape newlines, quotes and slashes", () => {
  const m = collector.metricWriter();
  m.add("value", 1, { node: 'a"\n\\b' });
  assert.match(m.text(), /node="a\\"\\n\\\\b"/);
  assert.throws(() => m.add("invalid", NaN));
});
