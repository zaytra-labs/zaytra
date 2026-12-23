import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, test } from "node:test";
import { fileURLToPath } from "node:url";

const cli = fileURLToPath(new URL("../cli.ts", import.meta.url));
const roots: string[] = [];

/** A client project with an installed platform that ships the given services. */
function clientProject(
  files: Record<string, string>,
  { services = {}, zaytra = {} }: { services?: object; zaytra?: object } = {},
): string {
  const root = mkdtempSync(join(tmpdir(), "zaytra-build-"));
  roots.push(root);
  const project: Record<string, string> = {
    "node_modules/zaytra/package.json": JSON.stringify({ name: "zaytra", ...zaytra }),
    "node_modules/zaytra/dist/platform.json": JSON.stringify({ services, apps: {} }),
    "zaytra.yml": "{}",
    ...files,
  };
  for (const [file, content] of Object.entries(project)) {
    mkdirSync(dirname(join(root, file)), { recursive: true });
    writeFileSync(join(root, file), content);
  }
  return root;
}

function zaytra(cwd: string, ...args: string[]) {
  const { CONFIG_FILE: _, ...env } = process.env;
  return spawnSync(
    process.execPath,
    ["--import", import.meta.resolve("tsx"), "--conditions=zaytra-source", cli, ...args],
    { cwd, env, encoding: "utf8", timeout: 60000 },
  );
}

const build = (cwd: string, ...args: string[]) =>
  zaytra(cwd, "build", "--no-eslint", "--no-typecheck", ...args);
const units = (root: string) =>
  JSON.parse(readFileSync(join(root, ".zaytra/build/project.json"), "utf8"));

const manifest = '{"type":"module","dependencies":{"zaytra":"0.0.3"}}';
const service = "export const name: string = 'service';\n";

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { recursive: true, force: true });
  }
});

test("SC-pj8p: a failed client build prints the last TypeScript diagnostic through a pipe", () => {
  const root = clientProject({
    "tsconfig.json": '{"compilerOptions":{"types":[],"skipLibCheck":true}}',
    // Exceed the pipe buffer so an immediate process.exit() would lose the final diagnostic.
    "services/demo/src/runtime.ts": Array.from(
      { length: 3500 },
      (_, i) => `const value${i}: number = "broken";`,
    ).join("\n"),
  });
  const result = zaytra(root, "build", "--no-eslint");
  assert.equal(result.status, 1, result.error?.message);
  assert.match(result.stderr, /services[\\/]demo[\\/]src[\\/]runtime\.ts\(3500,7\): error TS2322/);
});

test("SC-pj7a SC-pj7b: a nested build finds a new service and skips a directory without a marker", () => {
  const root = clientProject({
    "package.json": manifest,
    "services/reports/src/runtime.ts": service,
    "services/notes/README.txt": "not a service",
  });
  const result = build(join(root, "services/reports/src"));
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.ok(existsSync(join(root, ".zaytra/build/services/reports/runtime.js")));
  assert.ok(!existsSync(join(root, ".zaytra/build/services/notes")));
  assert.deepEqual(Object.keys(units(root).services), ["reports"]);
  assert.equal(units(root).services.reports.entry, "services/reports/runtime.js");
});

test("SC-pj7c: a project service with the name of a platform service is refused", () => {
  const root = clientProject(
    {
      "package.json": manifest,
      "services/billing/src/runtime.ts": service,
      "services/reports/src/runtime.ts": service,
    },
    { services: { billing: {} } },
  );
  const result = build(root);
  assert.notEqual(result.status, 0);
  assert.match(result.stderr, /reuse platform names: services\/billing/);
  assert.ok(!existsSync(join(root, ".zaytra/build")));
});

test("SC-pj7d: an App manifest with a foreign code is refused", () => {
  const root = clientProject({
    "package.json": manifest,
    "apps/crm/app.manifest.ts": 'export const manifest = { code: "sales" };\n',
    "apps/crm/src/index.ts": service,
  });
  const result = build(root);
  assert.equal(result.status, 1);
  assert.match(result.stdout, /must export one manifest with code "crm", found \["sales"\]/);
});

test("SC-pj7e: every command warns about a CLI that the installed platform does not expect", () => {
  const cliVersion = JSON.parse(
    readFileSync(new URL("../../package.json", import.meta.url), "utf8"),
  ).version;
  const project = (required: string) =>
    clientProject(
      { "package.json": manifest },
      { zaytra: { version: "0.0.5", dependencies: { "@zaytra/cli": required } } },
    );
  const outdated = project("999.0.0");
  for (const args of [["--help"], ["build", "--no-eslint", "--no-typecheck"]]) {
    const { stderr } = zaytra(outdated, ...args);
    assert.ok(
      stderr.includes(`requires @zaytra/cli 999.0.0, but @zaytra/cli is ${cliVersion}`),
      stderr,
    );
  }
  assert.doesNotMatch(zaytra(project(cliVersion), "--help").stderr, /requires @zaytra\/cli/);
});

test("SC-pj7g SC-pj7k: a build names the package that the project does not declare", () => {
  const root = clientProject(
    {
      "package.json": manifest,
      "node_modules/jose/package.json": '{"name":"jose","main":"index.js"}',
      "node_modules/jose/index.js": "export const jose = 1;",
      "services/reports/src/runtime.ts":
        'import { jose } from "jose";\nimport { graphql } from "graphql";\nexport default [jose, graphql];\n',
    },
    { zaytra: { dependencies: { jose: "6.0.0" }, peerDependencies: { graphql: "16.0.0" } } },
  );
  const result = build(root);
  assert.equal(result.status, 1);
  for (const error of [
    'package "jose" is not listed in package.json dependencies',
    'package "graphql" is a peer dependency of zaytra and is not installed; add it to package.json dependencies',
  ]) {
    assert.ok(result.stdout.includes(`services/reports/src/runtime.ts: ${error}`), result.stdout);
  }
  assert.ok(!existsSync(join(root, ".zaytra/build/services/reports/runtime.js")));
});

test("SC-pj7h: one service can be built before the first full build", () => {
  const root = clientProject({
    "package.json": manifest,
    "services/reports/src/runtime.ts": service,
    "apps/crm/app.manifest.ts": 'export const manifest = { code: "crm" };\n',
    "apps/crm/src/index.ts": service,
  });
  const result = build(root, "-s", "reports");
  assert.equal(result.status, 0, result.stdout + result.stderr);
  assert.match(result.stderr, /left out of the units manifest: crm/);
  assert.deepEqual(Object.keys(units(root).services), ["reports"]);
  assert.deepEqual(units(root).apps, {});
});
