import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { spawn } from "node:child_process";
import { createWriteStream, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { environment } from "../fixtures/environment.mjs";

const [topology, spec, ...args] = process.argv.slice(2);
if (!spec?.endsWith(".spec.ts")) {
  throw new Error("Pass one .spec.ts file, not a directory");
}
const { config, env, tokens, directory, databases, runtimeConfigs } = environment(topology);
rmSync(resolve(directory, "tests.log"), { force: true });
const children = [];
const runtimes = new Map();
let control;
async function kill(child) {
  if (child.exitCode !== null || child.signalCode !== null) {
    return;
  }
  const exited = new Promise((accept) => child.once("exit", accept));
  child.kill("SIGKILL");
  await exited;
}
function start(name, argv, overrides = {}) {
  const log = createWriteStream(resolve(directory, `${name}.log`));
  const child = spawn(process.execPath, argv, {
    env: { ...env, ...overrides },
    stdio: ["ignore", "pipe", "pipe"],
  });
  child.stdout.pipe(log);
  child.stderr.pipe(log);
  children.push(child);
  return child;
}
function finished(child) {
  return new Promise((accept, reject) => {
    child.once("error", reject);
    child.once("exit", (code, signal) =>
      code === 0
        ? accept()
        : reject(new Error(`Process failed (${code ?? signal}); logs: ${directory}`)),
    );
  });
}
async function ready(url, child) {
  const deadline = Date.now() + 120000;
  while (Date.now() < deadline) {
    if (child.exitCode !== null || child.signalCode !== null) {
      throw new Error(`Runtime exited; logs: ${directory}`);
    }
    try {
      if ((await fetch(url, { signal: AbortSignal.timeout(1000) })).ok) {
        return;
      }
    } catch {}
    await delay(200);
  }
  throw new Error(`Readiness timeout: ${url}; logs: ${directory}`);
}
const admin = new pg.Client({
  host: "127.0.0.1",
  port: 15432,
  user: "postgres",
  password: "postgres",
  database: "postgres",
});
const ownedDatabases = [];
try {
  const ports = new Set([
    config.gateway.admin.port,
    config.services.apps.public_http.port,
    ...Object.values(config.services).flatMap((service) => Object.values(service.ports ?? {})),
    ...Object.values(config.runtimes).map((runtime) => runtime.health_port),
    ...Object.values(config.runtimes)
      .filter((runtime) => runtime.broker)
      .map((runtime) => Number(new URL(runtime.broker.base_url).port)),
    ...(topology === "distributed" ? [13044] : []),
  ]);
  for (const port of ports) {
    await new Promise((accept, reject) => {
      const probe = createServer();
      probe.once("error", reject);
      probe.listen(port, "127.0.0.1", () => probe.close(accept));
    });
  }
  await admin.connect();
  for (const database of Object.values(databases)) {
    await admin.query(`CREATE DATABASE "${database}"`);
    ownedDatabases.push(database);
  }
  const portal = new pg.Client({
    host: "127.0.0.1",
    port: 15432,
    user: "postgres",
    password: "postgres",
    database: databases.portal,
  });
  await portal.connect();
  try {
    await portal.query(readFileSync("infra/postgres/init.sql", "utf8").split("\\c portal")[1]);
  } finally {
    await portal.end();
  }
  await finished(
    start("migrate", [
      "--import",
      "tsx",
      "--conditions=zaytra-source",
      "packages/cli/src/cli.ts",
      "db",
      "migrate",
    ]),
  );
  await finished(
    start("schema", [
      "--import",
      "tsx",
      "--conditions=zaytra-source",
      "packages/cli/src/cli.ts",
      "schema",
      "build",
      "--config",
      env.CONFIG_FILE,
    ]),
  );
  const scheduleClock = process.env.E2E_SCHEDULE_CLOCK === "1";
  if (scheduleClock) {
    const tick = Date.parse("2030-01-01T03:00:00.000Z");
    env.E2E_CLOCK_OFFSET_MS = String(tick - 30000 - Date.now());
    env.E2E_SCHEDULE_TICK_REAL = String(Date.now() + 30000);
  }
  for (const [runtime, assignment] of Object.entries(config.runtimes)) {
    const argv = [
      ...(scheduleClock ? ["--import", "./e2e/fixtures/clock.mjs"] : []),
      "services/bootstrap/dist/main.js",
    ];
    const overrides = {
      ...(process.env.E2E_RETAINED === "1" && assignment.roles.includes("scheduler")
        ? { ZAYTRA_RETAINED_EXECUTOR: "true" }
        : {}),
      CONFIG_FILE: runtimeConfigs[runtime],
      ZAYTRA_RUNTIME: runtime,
      ZAYTRA_BROKER_TOKEN: tokens[runtime],
    };
    const child = start(runtime, argv, overrides);
    runtimes.set(runtime, { child, argv, overrides, assignment });
    await ready(`http://127.0.0.1:${assignment.health_port}/ready`, child);
  }
  if (!scheduleClock) {
    const gateway = start("gateway", [
      "--import",
      "tsx",
      "--conditions=zaytra-source",
      "packages/cli/src/cli.ts",
      "gateway",
    ]);
    await ready("http://127.0.0.1:14001/healthcheck", gateway);
  }
  if (process.env.E2E_RUNTIME_CONTROL === "1") {
    const token = randomBytes(32).toString("hex");
    const runtime = topology === "monolith" ? "monolith" : "background";
    let restarting = false;
    control = createHttpServer(async (request, response) => {
      if (
        request.method !== "POST" ||
        request.url !== "/restart-worker" ||
        request.headers.authorization !== `Bearer ${token}`
      ) {
        response.writeHead(403).end();
        return;
      }
      if (restarting) {
        response.writeHead(409).end();
        return;
      }
      restarting = true;
      try {
        const state = runtimes.get(runtime);
        await kill(state.child);
        state.child = start(`${runtime}-recovery`, state.argv, state.overrides);
        await ready(`http://127.0.0.1:${state.assignment.health_port}/ready`, state.child);
        response
          .writeHead(200, { "content-type": "application/json" })
          .end(JSON.stringify({ restarted: runtime }));
      } catch (error) {
        response.writeHead(500).end(String(error));
      } finally {
        restarting = false;
      }
    });
    await new Promise((accept) => control.listen(0, "127.0.0.1", accept));
    env.E2E_CONTROL_URL = `http://127.0.0.1:${control.address().port}`;
    env.E2E_CONTROL_TOKEN = token;
  }
  await finished(
    start("tests", [
      "node_modules/@playwright/test/cli.js",
      "test",
      "--config",
      "e2e/playwright.config.ts",
      spec,
      ...args,
    ]),
  );
  console.log(`Passed ${topology}: ${spec}`);
} finally {
  if (control) {
    await new Promise((accept) => control.close(accept));
  }
  for (const child of children.reverse()) {
    if (child.exitCode !== null || child.signalCode !== null) {
      continue;
    }
    child.kill("SIGTERM");
    await Promise.race([
      new Promise((accept) => child.once("exit", accept)),
      delay(35000, undefined, { ref: false }),
    ]);
    if (child.exitCode === null && child.signalCode === null) {
      const exited = new Promise((accept) => child.once("exit", accept));
      child.kill("SIGKILL");
      await exited;
    }
  }
  for (const database of ownedDatabases) {
    await admin.query(`DROP DATABASE "${database}" WITH (FORCE)`);
  }
  await admin.end();
}
