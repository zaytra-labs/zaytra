// Smoke test of a client project created by `zaytra create` from the package tarballs: starts
// `zaytra-runtime` with every process (`ZAYTRA_MODE=all`), checks that the admin API answers through
// the admin gateway, including a project service built on `defineService`, and that the admin panel
// signs in, opens the organization and the project and renders project pages without server errors.
//
// The project must be built and migrated (`zaytra codegen`, `zaytra build`, `zaytra schema build`,
// `zaytra admin build`, `zaytra db migrate`) and its infrastructure must run (`docker compose up`).
//
// Usage:
//   node scripts/smoke-client-project.mjs --project <dir> --service <name> [--admin-module <name>]
//     [--artifacts <dir>]
//
// The service is a project service created by `zaytra add service <name>`: its scaffolded
// `<name>Query { status }` must answer "ok". The admin module, when given, is a module created by
// `zaytra add admin <name> --service <service>`; its page must render inside the admin shell.
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { parseArgs, parseEnv } from "node:util";
import { chromium, expect, request } from "@playwright/test";
import { parse as parseYaml } from "yaml";

const STARTUP_TIMEOUT_MS = 240_000;
const NAVIGATION_TIMEOUT_MS = 60_000;

const { values } = parseArgs({
  options: {
    project: { type: "string" },
    service: { type: "string" },
    "admin-module": { type: "string" },
    artifacts: { type: "string" },
  },
});
if (!values.project || !values.service) {
  throw new Error("Usage: smoke-client-project.mjs --project <dir> --service <name>");
}
const projectDir = resolve(values.project);
const serviceName = values.service;
const adminModule = values["admin-module"];
const artifactsDir = resolve(values.artifacts ?? join(projectDir, ".smoke"));
mkdirSync(artifactsDir, { recursive: true });

const config = parseYaml(readFileSync(join(projectDir, "zaytra.yml"), "utf8"));
const healthPort = config.runtimes[config.global.runtime].health_port;
const gatewayUrl = `http://127.0.0.1:${config.gateway.admin.port}`;
const envPath = join(projectDir, ".env");
const projectEnv = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
const adminUrl = config.admin.public_base_url.replace(
  /\$\{([A-Z_]+)(?::-([^}]*))?\}/g,
  (_, name, fallback) => process.env[name] ?? projectEnv[name] ?? fallback,
);
const local = new URL(adminUrl);
assert(
  local.origin === adminUrl &&
    ["localhost", "127.0.0.1", "[::1]"].includes(local.hostname) &&
    Number(local.port) === config.admin.ingress.port,
  "Smoke tests require the local Admin ingress origin",
);

function step(message) {
  console.log(`\n▶ ${message}`);
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

const sleep = (ms) => new Promise((done) => setTimeout(done, ms));

/** Starts every runtime process of the project; its output is kept for the failure report. */
function startRuntime() {
  step("zaytra-runtime ZAYTRA_MODE=all");
  const log = [];
  const child = spawn(join(projectDir, "node_modules", ".bin", "zaytra-runtime"), [], {
    cwd: projectDir,
    stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, ZAYTRA_MODE: "all" },
  });
  for (const stream of [child.stdout, child.stderr]) {
    stream.setEncoding("utf8");
    stream.on("data", (chunk) => log.push(chunk));
  }
  const exited = new Promise((done) => child.once("exit", done));
  return {
    child,
    log,
    async stop() {
      if (child.exitCode === null) {
        child.kill("SIGTERM");
        const timeout = sleep(30_000).then(() => child.kill("SIGKILL"));
        await Promise.race([exited, timeout]);
      }
      writeFileSync(join(artifactsDir, "runtime.log"), log.join(""));
    },
  };
}

async function reachable(check) {
  try {
    return await check();
  } catch {
    return false;
  }
}

async function waitUntilReady(runtime) {
  const checks = {
    [`backend /ready on port ${healthPort}`]: async () => {
      const response = await fetch(`http://127.0.0.1:${healthPort}/ready`);
      return response.status === 200 || response.status === 204;
    },
    [`admin gateway ${gatewayUrl}`]: async () => {
      const response = await fetch(`${gatewayUrl}/graphql`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ query: "{ __typename }" }),
      });
      return response.status === 200;
    },
    [`admin panel ${adminUrl}`]: async () => (await fetch(`${adminUrl}/sign-in`)).status === 200,
  };
  const pending = new Set(Object.keys(checks));
  const deadline = Date.now() + STARTUP_TIMEOUT_MS;
  while (pending.size > 0) {
    if (runtime.child.exitCode !== null) {
      throw new Error(`zaytra-runtime exited with ${runtime.child.exitCode}`);
    }
    if (Date.now() > deadline) {
      throw new Error(`Not ready in ${STARTUP_TIMEOUT_MS / 1000}s: ${[...pending].join(", ")}`);
    }
    for (const name of pending) {
      if (await reachable(checks[name])) {
        console.log(`  ${name}: ok`);
        pending.delete(name);
      }
    }
    await sleep(1000);
  }
}

async function graphql(query, variables = {}, headers = {}) {
  const response = await fetch(`${gatewayUrl}/graphql`, {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ query, variables }),
  });
  const text = await response.text();
  assert(response.status === 200, `Gateway answered ${response.status}: ${text}`);
  return JSON.parse(text);
}

/** Data of a query that must succeed; a GraphQL error fails the smoke test. */
async function data(query, variables, headers) {
  const body = await graphql(query, variables, headers);
  assert(!body.errors, `GraphQL errors: ${JSON.stringify(body.errors)}`);
  return body.data;
}

function noUserErrors(payload, operation) {
  assert(
    payload.userErrors.length === 0,
    `${operation} failed: ${JSON.stringify(payload.userErrors)}`,
  );
}

/** A user with an organization and a project, created through the public admin API. */
async function createWorkspace(client) {
  step("admin API: sign up, organization and project");
  const suffix = randomUUID().slice(0, 8);
  const credentials = { email: `smoke-${suffix}@example.com`, password: `Smoke!${suffix}Aa1` };
  const post = async (path, data) => {
    const response = await client.post(adminUrl + "/api/auth/" + path, {
      headers: { origin: adminUrl, "x-zaytra-auth": "1" },
      maxRedirects: 0,
      data,
    });
    assert(response.ok(), "Admin " + path + " failed with HTTP " + response.status());
    return response.json();
  };
  const { attemptId } = await post("start", { channel: "headless", consent: true });
  const login = await post("step", {
    attemptId,
    step: { kind: "password/sign-up", ...credentials },
  });
  assert(
    login.status === "completed" && login.accessToken,
    "Use a local realm with immediate password registration",
  );
  const auth = { authorization: "Bearer " + login.accessToken };
  const profile = await data("{ currentUser { id } }", {}, auth);
  assert(profile.currentUser?.id, "Smoke owner must be authenticated");

  const organization = { name: `smoke-org-${suffix}`, displayName: `Smoke org ${suffix}` };
  const { organizationCreate } = await data(
    `
  mutation SmokeOrganizationCreate($input: OrganizationCreateInput!) {
    organizationCreate(input: $input) {
      organization {
        id
      }
      userErrors {
        code
        message
      }
    }
  }
`,
    { input: organization },
    auth,
  );
  noUserErrors(organizationCreate, "organizationCreate");
  const organizationId = organizationCreate.organization.id;

  const project = { name: `smoke-project-${suffix}`, displayName: `Smoke project ${suffix}` };
  const { projectCreate } = await data(
    `
  mutation SmokeProjectCreate($input: ProjectCreateInput!) {
    projectCreate(input: $input) {
      project {
        name
      }
      userErrors {
        code
        message
      }
    }
  }
`,
    { input: { organizationId, ...project } },
    { ...auth, "x-organization-id": organizationId },
  );
  noUserErrors(projectCreate, "projectCreate");
  console.log(`  ${credentials.email} → ${organization.name}/${project.name}: ok`);
  return {
    credentials,
    logout: () => post("logout", { loginId: login.loginId }),
    organization,
    project,
    headers: {
      ...auth,
      "x-organization-id": organizationId,
      "x-project-name": projectCreate.project.name,
    },
  };
}

async function checkApi(workspace) {
  step("admin API: platform and project services");
  const platform = await data(
    "query SmokeProject { currentProject { name } }",
    {},
    workspace.headers,
  );
  assert(platform.currentProject?.name === workspace.project.name, "currentProject did not answer");
  console.log("  currentProject (platform service): ok");

  const field = `${serviceName.replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())}Status`;
  const service = await data(`query SmokeStatus { ${field} }`, {}, workspace.headers);
  assert(
    service[field] === "ok",
    `${field} answered ${JSON.stringify(service[field])} instead of "ok"`,
  );
  console.log(`  ${field} (defineService project service): ok`);

  const anonymous = await graphql(`query SmokeStatus { ${field} }`);
  assert(
    anonymous.errors?.some((error) => error.extensions?.code === "UNAUTHENTICATED"),
    `${field} answered a request without credentials: ${JSON.stringify(anonymous)}`,
  );
  console.log(`  ${field} without credentials: UNAUTHENTICATED`);
}

async function checkAdmin(workspace) {
  step("admin panel");
  // CHROMIUM_EXECUTABLE_PATH runs a browser that is not installed by `playwright install`.
  const browser = await chromium.launch(
    process.env.CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.CHROMIUM_EXECUTABLE_PATH }
      : {},
  );
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  page.setDefaultTimeout(NAVIGATION_TIMEOUT_MS);
  const failures = [];
  // Both catalogs use AdminExtensions. The organization catalog must have no project selection.
  let catalogScope = null;
  const requestedCatalogs = new Set();
  page.on("request", (req) => {
    if (
      new URL(req.url()).pathname !== "/graphql" ||
      req.method() !== "POST" ||
      !req.headers()["content-type"]?.startsWith("application/json") ||
      req.postDataJSON()?.operationName !== "AdminExtensions"
    ) {
      return;
    }
    const headers = req.headers();
    if (!catalogScope || headers["x-organization-id"] !== workspace.headers["x-organization-id"]) {
      failures.push("Extensions requested without the selected organization");
    } else if (
      catalogScope === "organization" &&
      ("x-project-name" in headers || "x-project-id" in headers)
    ) {
      failures.push("Organization extensions requested with a project selection");
    } else if (catalogScope === "project" && headers["x-project-name"] !== workspace.project.name) {
      failures.push("Project extensions requested without the selected project");
    }
    requestedCatalogs.add(catalogScope);
  });
  page.on("pageerror", (error) => failures.push(`page error: ${error.message}`));
  page.on("response", (response) => {
    if (response.status() >= 500) {
      failures.push(
        `${response.status()} ${response.request().method()} ${new URL(response.url()).pathname}`,
      );
    }
  });
  const expectPage = async (label, check) => {
    await page.waitForLoadState("networkidle");
    const text = await page.locator("body").innerText();
    assert(!text.includes("This page could not be found"), `${label}: 404 at ${page.url()}`);
    if (check) {
      await check();
    }
    assert(failures.length === 0, `${label}: ${failures.join("; ")}`);
    console.log(`  ${label}: ok`);
  };
  try {
    await page.goto(`${adminUrl}/sign-in`);
    const email = page.locator('[data-zaytra-field="emailAddress"]');
    const primary = page.locator('[data-zaytra-element="primaryButton"]');
    // As in the Admin browser suite, wait for hydration before filling the server-rendered field.
    await expect
      .poll(() =>
        email.evaluate((node) => Object.keys(node).some((key) => key.startsWith("__reactProps"))),
      )
      .toBe(true);
    await email.fill(workspace.credentials.email);
    await primary.click();
    await page.locator('[data-zaytra-field="password"]').fill(workspace.credentials.password);
    await primary.click();
    await page.getByTestId("complete-profile-first-name-input").fill("Smoke");
    await page.getByTestId("complete-profile-last-name-input").fill("Test");
    await page.getByTestId("complete-profile-submit-button").click();
    await page.waitForURL(/\/workspace$/);
    await expectPage("sign in and workspace");

    catalogScope = "organization";
    await page.getByText(workspace.organization.displayName, { exact: true }).first().click();
    await page.waitForURL(new RegExp(`/workspace/${workspace.organization.name}$`));
    await expectPage("organization page", () =>
      expect.poll(() => requestedCatalogs.has("organization")).toBe(true),
    );

    // The project card opens the project home page.
    catalogScope = "project";
    await page.getByText(workspace.project.displayName, { exact: true }).first().click();
    const projectPath = `/${workspace.organization.name}/${workspace.project.name}`;
    await page.waitForURL((url) => url.pathname.startsWith(`${projectPath}/`));
    await expectPage(`project home ${new URL(page.url()).pathname}`, async () => {
      await expect.poll(() => requestedCatalogs.has("project")).toBe(true);
      await page.getByText(workspace.project.displayName).first().waitFor();
    });

    const pages = [
      { path: "files" },
      { path: "system/settings/apps" },
      { path: "system/activity/audit-log" },
    ];
    if (adminModule) {
      // The page scaffolded by `zaytra add admin` names the module and the current project.
      pages.push({
        path: `modules/${adminModule}`,
        text: `module of project ${workspace.project.name}`,
      });
    }
    for (const { path, text } of pages) {
      await page.goto(`${adminUrl}${projectPath}/${path}`);
      await expectPage(`project page ${path}`, async () => {
        if (text) {
          await page.getByText(text).waitFor();
        }
      });
      await page.screenshot({ path: join(artifactsDir, `${path.replaceAll("/", "-")}.png`) });
    }
  } catch (error) {
    await page.screenshot({ path: join(artifactsDir, "admin-failure.png"), fullPage: true });
    throw error;
  } finally {
    await browser.close();
  }
}

const api = await request.newContext();
const runtime = startRuntime();
try {
  await waitUntilReady(runtime);
  const workspace = await createWorkspace(api);
  try {
    await checkApi(workspace);
  } finally {
    await workspace.logout();
  }
  await checkAdmin(workspace);
  console.log("\n✅ client project smoke test passed");
} catch (error) {
  console.error(`\n❌ client project smoke test failed: ${error.message}`);
  console.error(`\n--- zaytra-runtime output (last 200 lines) ---`);
  console.error(runtime.log.join("").split("\n").slice(-200).join("\n"));
  process.exitCode = 1;
} finally {
  await api.dispose();
  await runtime.stop();
}
