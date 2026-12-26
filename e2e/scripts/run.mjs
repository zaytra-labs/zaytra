import { randomBytes } from "node:crypto";
import { createServer as createHttpServer } from "node:http";
import { pathToFileURL } from "node:url";
import { spawn } from "node:child_process";
import { cpSync, createWriteStream, readFileSync, rmSync } from "node:fs";
import { createServer } from "node:net";
import { resolve } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import pg from "pg";
import { OPS_ROUTES, startAdmin } from "../fixtures/admin-shell.mjs";
import { environment } from "../fixtures/environment.mjs";
import { openStripeSandbox } from "../fixtures/stripe-sandbox.mjs";
import { POSTGRES_PORT, standPort } from "../fixtures/stand.ts";

const [topology, spec, ...args] = process.argv.slice(2);
if (!spec?.endsWith(".spec.ts")) {
  throw new Error("Pass one .spec.ts file, not a directory");
}
const sandbox = process.env.E2E_STRIPE ? await openStripeSandbox(process.env.E2E_STRIPE) : null;
const { config, env, tokens, directory, databases, runtimeConfigs } = environment(
  topology,
  sandbox?.configure,
);
if (sandbox) {
  Object.assign(env, sandbox.env, { BILLING_ACCOUNT: config.services.billing.payments.account });
}
env.ZAYTRA_COVERAGE_TOPOLOGY = topology;
// Keep the test gateway health listener separate from a running development gateway.
env.ZAYTRA_ADMIN_HEALTH_PORT = env.E2E_GATEWAY_HEALTH_PORT || String(standPort(14101));
env.ZAYTRA_HEALTH_HOST = "127.0.0.1";
env.ZAYTRA_COVERAGE_FULL_RUN = "0";
env.ZAYTRA_COVERAGE_MODE =
  [
    env.E2E_CACHE === "1" && "cache",
    env.E2E_RUNTIME_CONTROL === "1" && "recovery",
    env.E2E_SCHEDULE_CLOCK === "1" && "schedule",
    env.E2E_RETAINED === "1" && "retained",
  ]
    .filter(Boolean)
    .join("+") || "default";
rmSync(resolve(directory, "tests.log"), { force: true });
// Do not inherit an operator transport for synthetic users. Only the mail spec
// starts an SMTP sink, in the same process that checks the received messages.
for (const key of [
  "IAM_PLATFORM_SMTP_URL",
  "IAM_PLATFORM_EMAIL_FROM",
  "IAM_PLATFORM_EMAIL_NAME",
  "IAM_LOCAL_MAILPIT",
  "IAM_REQUIRE_EMAIL_VERIFICATION",
  "OPS_GATEWAY_TOKEN",
  "OPS_AUTH_CLIENT_SECRET",
  "OPS_AUTH_CALLBACK_URLS",
]) {
  delete env[key];
}
const adminBrowser = [spec, ...args].some(
  (file) => file.includes("/browser/") && file.endsWith(".spec.ts"),
);
const platformMail =
  adminBrowser || [spec, ...args].some((file) => file.endsWith("platform-mail.spec.ts"));
let adminIngress;
if (platformMail) {
  env.IAM_PLATFORM_SMTP_URL = `smtp://127.0.0.1:${standPort(15125)}`;
  env.IAM_PLATFORM_EMAIL_FROM = "iam@example.test";
  env.IAM_LOCAL_MAILPIT = "true";
}
if (adminBrowser) {
  const origin = config.admin.ops.public_base_url;
  env.E2E_OPS_ORIGIN = origin;
  env.OPS_AUTH_CLIENT_SECRET = randomBytes(32).toString("base64url");
  env.OPS_AUTH_CALLBACK_URLS = JSON.stringify([origin + "/api/auth/callback"]);
  env.OPS_GATEWAY_TOKEN = randomBytes(32).toString("base64url");
}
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
function start(name, argv, overrides = {}, baseEnv = env) {
  const log = createWriteStream(resolve(directory, `${name}.log`));
  const child = spawn(process.execPath, argv, {
    env: { ...baseEnv, ...overrides },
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
  port: POSTGRES_PORT,
  user: "postgres",
  password: "postgres",
  database: "postgres",
});
// Own the registered callback so a browser redirect never reaches another
// local process. The listener serves no application code and logs no URL.
const authCallback = createHttpServer((request, response) => {
  if (request.method !== "GET" || !request.url?.startsWith("/api/auth/callback?")) {
    response.writeHead(404).end();
    return;
  }
  response
    .writeHead(200, {
      "content-type": "text/plain",
      "cache-control": "no-store",
      "referrer-policy": "no-referrer",
    })
    .end("Code received");
});
const ownedDatabases = [];
/** Stands share the build directory, so they compose the schema and start the gateway in turn. */
async function exclusively(work) {
  await admin.query("SELECT pg_advisory_lock(hashtext('zaytra-e2e-build'))");
  try {
    return await work();
  } finally {
    await admin.query("SELECT pg_advisory_unlock(hashtext('zaytra-e2e-build'))");
  }
}
try {
  await new Promise((accept, reject) =>
    authCallback.once("error", reject).listen(0, "127.0.0.1", accept),
  );
  env.ADMIN_AUTH_CALLBACK_URLS = JSON.stringify([
    "http://127.0.0.1:" + authCallback.address().port + "/api/auth/callback",
    ...(adminBrowser ? [config.admin.public_base_url + "/api/auth/callback"] : []),
  ]);
  const ports = new Set([
    ...(platformMail ? [standPort(15125)] : []),
    ...(adminBrowser
      ? [config.admin.server.port, config.admin.server.port + 1, config.admin.ingress.port]
      : []),
    config.gateway.admin.port,
    ...(env.E2E_SCHEDULE_CLOCK === "1" ? [] : [Number(env.ZAYTRA_ADMIN_HEALTH_PORT)]),
    config.services.apps.public_http.port,
    config.services.billing.webhook.port,
    ...Object.values(config.services).flatMap((service) => Object.values(service.ports ?? {})),
    ...Object.values(config.runtimes).map((runtime) => runtime.health_port),
    ...Object.values(config.runtimes)
      .filter((runtime) => runtime.broker)
      .map((runtime) => Number(new URL(runtime.broker.base_url).port)),
    ...(topology === "distributed" ? [standPort(13044)] : []),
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
  const business = new pg.Client({
    host: "127.0.0.1",
    port: POSTGRES_PORT,
    user: "postgres",
    password: "postgres",
    database: databases.business,
  });
  await business.connect();
  try {
    await business.query(readFileSync("infra/postgres/init.sql", "utf8"));
  } finally {
    await business.end();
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
  await exclusively(async () => {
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
    // The routes name the ports of this stand, and the next stand overwrites the build output.
    if (adminBrowser) {
      // Only one stand may install the shared, content-hashed Next assets at a time.
      cpSync("admin/.next/static", "admin/.next/standalone/admin/.next/static", {
        recursive: true,
        force: false,
      });
      cpSync(resolve(".zaytra/build", OPS_ROUTES), resolve(directory, OPS_ROUTES));
    }
  });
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
  if (sandbox) {
    Object.assign(env, await sandbox.listen(config.services.billing.webhook.port, directory));
  }
  if (!scheduleClock) {
    env.E2E_ADMISSION_CLOCK = resolve(directory, databases.business + ".clock");
    await exclusively(async () => {
      const gateway = start(
        "gateway",
        ["--import", "tsx", "--conditions=zaytra-source", "packages/cli/src/cli.ts", "gateway"],
        {
          NODE_OPTIONS: [
            env.NODE_OPTIONS,
            "--import=" + pathToFileURL(resolve("e2e/fixtures/admission-clock.mjs")).href,
          ]
            .filter(Boolean)
            .join(" "),
        },
      );
      await ready(`http://127.0.0.1:${standPort(14001)}/healthcheck`, gateway);
    });
  }
  if (adminBrowser) {
    env.E2E_ADMIN_ORIGIN = config.admin.public_base_url;
    adminIngress = await startAdmin({ config, env, directory, start, ready });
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
  await sandbox?.close();
  if (adminIngress) {
    adminIngress.closeAllConnections();
    await new Promise((accept) => adminIngress.close(accept));
  }
  if (authCallback.listening) {
    authCallback.closeAllConnections();
    await new Promise((accept) => authCallback.close(accept));
  }
  if (env.E2E_ADMISSION_CLOCK) {
    rmSync(env.E2E_ADMISSION_CLOCK, { force: true });
  }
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
