import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { after, describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const main = fileURLToPath(new URL("../../src/main.ts", import.meta.url));
const tsconfig = fileURLToPath(new URL("../../tsconfig.json", import.meta.url));
const databaseUrl = process.env.BOOTSTRAP_TEST_DATABASE_URL;
const tokens = { current: "current-token", control: "control-token", owner: "owner-token" };
const projects: string[] = [];

after(() => {
  for (const directory of projects) {
    rmSync(directory, { recursive: true, force: true });
  }
});

interface ServiceOptions {
  readonly db?: Record<string, unknown>;
  readonly ports?: Record<string, number>;
}

interface ProjectOptions {
  /** Services of the topology with their configuration. */
  readonly services: Record<string, ServiceOptions>;
  readonly roles?: readonly string[];
  readonly groups?: readonly string[];
  readonly runtime?: string;
  readonly healthPort?: number;
  /** Ports of the control plane owner; the Conductor port by default. */
  readonly controlPorts?: Record<string, number>;
  /** Services built by the platform package and by the client project. */
  readonly platform: Record<string, string>;
  readonly project?: Record<string, string>;
}

/** The entry of a built service. It reports its own start, so that a refused one is noticed. */
function entry(name: string, hooks = ""): string {
  return `
import { createServer } from "node:http";
export const runtimeDeclaration = {
  service: ${JSON.stringify(name)}, roles: ["api", "worker"], groups: [], queues: [], workflows: [],
};
export const loadServiceModule = async () => {
  class ServiceModule { onModuleInit() { console.log("STARTED ${name}"); ${hooks} } }
  return { ServiceModule };
};
`;
}

function writeFile(file: string, content: unknown): string {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, typeof content === "string" ? content : JSON.stringify(content));
  return file;
}

/** A client project with an installed platform package, as `zaytra build` leaves it. */
async function createProject(options: ProjectOptions) {
  const healthPort = options.healthPort ?? (await freePorts(1))[0];
  const root = realpathSync(mkdtempSync(join(tmpdir(), "zaytra-startup-")));
  projects.push(root);
  const manifest = (file: string, services: Record<string, string>, extra = {}) => {
    const units = Object.entries(services).map(([name, source]) => {
      writeFile(join(dirname(file), name, "runtime.mjs"), source);
      return [name, { entry: `${name}/runtime.mjs`, assets: name }];
    });
    return writeFile(file, {
      version: 1,
      services: Object.fromEntries(units),
      apps: {},
      ...extra,
    });
  };
  writeFile(join(root, "package.json"), { name: "client", private: true });
  writeFile(join(root, "node_modules/zaytra/package.json"), { name: "zaytra", version: "1.0.0" });
  const url = new URL(databaseUrl ?? "postgresql://postgres:postgres@127.0.0.1:1/unused");
  const db = {
    host: url.hostname,
    port: Number(url.port || 5432),
    user: url.username,
    password: url.password,
    database: url.pathname.slice(1),
  };
  const roles = options.roles ?? ["api"];
  const services = Object.keys(options.services);
  const owner = { roles: ["api"], broker: { base_url: "http://127.0.0.1:9" } };
  const config = {
    global: {
      environment: "development",
      log_level: "info",
      runtime: options.runtime ?? "current",
      instance: "test",
    },
    services: {
      ...Object.fromEntries(
        Object.entries(options.services).map(([name, service]) => [
          name,
          { ...service, db: { ...db, ...service.db } },
        ]),
      ),
      "workflow-control": { ports: options.controlPorts ?? { conductor: 9 }, db },
    },
    runtimes: {
      current: {
        services,
        roles,
        health_port: healthPort,
        ...(options.groups ? { worker_groups: options.groups } : {}),
        ...(roles.includes("api") ? { broker: { base_url: "http://127.0.0.1:7" } } : {}),
      },
      control: { ...owner, services: ["workflow-control"] },
      ...(roles.includes("api") ? {} : { owner: { ...owner, services } }),
    },
    workflows: {
      dbos_database_url: url.toString(),
      schema: "startup",
      instance_id: "test",
      app_name: "startup",
      admission_secret: "test".repeat(8),
      execution_version: "v1",
      drain_timeout_ms: 5000,
    },
  };
  writeFile(join(root, "deploy/zaytra.yml"), config);
  return {
    root,
    platform: manifest(
      join(root, "node_modules/zaytra/dist/platform.json"),
      { "workflow-control": entry("workflow-control"), ...options.platform },
      { graphql: "graphql" },
    ),
    project: manifest(join(root, ".zaytra/build/project.json"), options.project ?? {}),
  };
}

/** Runs the real bootstrap in the project until it is ready or exits. */
async function start(root: string) {
  const child = spawn(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), "--conditions=zaytra-source", main],
    {
      cwd: root,
      env: {
        PATH: process.env.PATH,
        CONFIG_FILE: "deploy/zaytra.yml",
        TSX_TSCONFIG_PATH: tsconfig,
        NO_COLOR: "1",
        ZAYTRA_BROKER_TOKEN: tokens.current,
        ZAYTRA_BROKER_TOKENS: JSON.stringify(tokens),
      },
      stdio: ["ignore", "pipe", "pipe"],
    },
  );
  let output = "";
  const exited = new Promise<number | null>((resolve) => child.once("exit", resolve));
  const ready = new Promise<"ready">((resolve) => {
    for (const stream of [child.stdout, child.stderr]) {
      stream.on("data", (chunk: Buffer) => {
        output += chunk.toString();
        if (output.includes("✓ Ready")) {
          resolve("ready");
        }
      });
    }
  });
  const deadline = setTimeout(() => child.kill("SIGKILL"), 60_000);
  const outcome = await Promise.race([exited, ready]);
  if (outcome === "ready") {
    child.kill("SIGTERM");
    await exited;
  }
  clearTimeout(deadline);
  return {
    outcome,
    output,
    started: [...output.matchAll(/STARTED ([\w-]+)/g)].map((match) => match[1]).sort(),
  };
}

async function refused(options: ProjectOptions, message: RegExp) {
  const project = await createProject(options);
  const result = await start(project.root);
  assert.equal(result.outcome, 1, result.output);
  assert.match(result.output, message);
  assert.deepEqual(result.started, [], result.output);
  return { ...result, ...project };
}

async function freePorts(count: number): Promise<number[]> {
  const servers = await Promise.all(
    Array.from(
      { length: count },
      () =>
        new Promise<ReturnType<typeof createServer>>((resolve) => {
          const server = createServer().listen(0, "127.0.0.1", () => resolve(server));
        }),
    ),
  );
  const ports = servers.map((server) => (server.address() as AddressInfo).port);
  await Promise.all(servers.map((server) => new Promise((resolve) => server.close(resolve))));
  return ports;
}

const both = { orders: entry("orders"), stock: entry("stock") };

describe("a runtime that must not start", () => {
  it("SC-w7f2: names both manifests when the project repeats a platform service", async () => {
    const { output, platform, project } = await refused(
      {
        services: { iam: {}, orders: {} },
        platform: { iam: entry("iam") },
        project: { iam: entry("iam"), orders: entry("orders") },
      },
      /Service "iam" is defined both by the platform/,
    );
    assert.ok(output.includes(platform) && output.includes(project), output);
    assert.match(output, /rename/i);
  });

  it("SC-k3pm: names an assigned service that neither manifest has", async () => {
    const { output, platform, project } = await refused(
      { services: { orders: {}, billing: {} }, platform: { orders: entry("orders") } },
      /Service "billing" is not listed in/,
    );
    assert.ok(output.includes(platform) && output.includes(project), output);
  });

  it("SC-n4x8: refuses a role or a worker group that a service does not declare", async () => {
    await refused(
      {
        services: { orders: {}, stock: {} },
        roles: ["api", "scheduler"],
        platform: both,
      },
      /Unsupported role orders\/scheduler/,
    );
    await refused(
      {
        services: { orders: {}, stock: {} },
        roles: ["worker"],
        groups: ["imports"],
        platform: both,
      },
      /Unknown worker group/,
    );
  });

  it("SC-j9r4: refuses local services that need different databases", async () => {
    const { output } = await refused(
      {
        services: { orders: {}, stock: { db: { database: "another" } } },
        platform: both,
      },
      /Services "orders" and "stock" require incompatible shared databases/,
    );
    assert.doesNotMatch(output, /postgres:postgres/);
  });

  it("SC-t2h6: refuses two API listeners on one port", async () => {
    await refused(
      {
        services: {
          orders: { ports: { admin_graphql: 4101 } },
          stock: { ports: { admin_graphql: 4101 } },
        },
        platform: both,
      },
      /Local port 4101 is used by both "orders.admin_graphql" and "stock.admin_graphql"/,
    );
  });

  it("SC-z1ra: refuses two auxiliary listeners on one port of a worker", async () => {
    await refused(
      {
        services: { orders: { ports: { metrics: 4102 } }, stock: { ports: { metrics: 4102 } } },
        roles: ["worker"],
        platform: both,
      },
      /Local port 4102 is used by both "orders.metrics" and "stock.metrics"/,
    );
  });

  it("SC-wfcl: refuses a control plane owner without the Conductor port", async () => {
    await refused(
      { services: { orders: {} }, roles: ["worker"], platform: both, controlPorts: {} },
      /workflow-control\.ports\.conductor must be a valid TCP port/,
    );
  });

  it("SC-n3k7: refuses a missing or unknown name of the current runtime", async () => {
    await refused({ services: { orders: {} }, platform: both, runtime: "" }, /global\.runtime/);
    await refused(
      { services: { orders: {} }, platform: both, runtime: "missing" },
      /Runtime "missing" has no assignment/,
    );
  });
});

describe("a runtime with its database", { skip: !databaseUrl }, () => {
  it("SC-b4q6: starts a project service next to a platform service", async () => {
    const [healthPort] = await freePorts(1);
    const { root } = await createProject({
      services: { iam: {}, billing: {} },
      roles: ["worker"],
      healthPort,
      platform: { iam: entry("iam") },
      project: { billing: entry("billing") },
    });
    const result = await start(root);
    assert.equal(result.outcome, "ready", result.output);
    assert.deepEqual(result.started, ["billing", "iam"]);
  });

  it("SC-t2h7: a worker ignores the equal ports of the APIs that it does not start", async () => {
    const [healthPort, port] = await freePorts(2);
    const { root } = await createProject({
      services: {
        orders: { ports: { admin_graphql: port! } },
        stock: { ports: { admin_graphql: port! } },
      },
      roles: ["worker"],
      healthPort,
      platform: both,
    });
    const result = await start(root);
    assert.equal(result.outcome, "ready", result.output);
    assert.deepEqual(result.started, ["orders", "stock"]);
  });

  it("SC-q7b5: a failed dependency of one service stops the whole runtime", async () => {
    const [healthPort, port] = await freePorts(2);
    const { root } = await createProject({
      services: { orders: {}, stock: {} },
      roles: ["worker"],
      healthPort,
      platform: {
        orders: entry(
          "orders",
          `return new Promise((resolve) => createServer().listen(${port}, "127.0.0.1", resolve));`,
        ),
        stock: entry("stock", `throw new Error("Stock storage is unavailable");`),
      },
    });
    const result = await start(root);
    assert.equal(result.outcome, 1, result.output);
    assert.match(result.output, /Stock storage is unavailable/);
    assert.doesNotMatch(result.output, /✓ Ready/);
    assert.ok(result.started.includes("orders"), result.output);
    // The listener of the healthy service is closed as well.
    await new Promise<void>((resolve, reject) => {
      const server = createServer().once("error", reject);
      server.listen(port, "127.0.0.1", () => server.close(() => resolve()));
    });
  });
});
