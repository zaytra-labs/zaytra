/**
 * Delivery smoke test: the `zaytra` package is checked the way a client will receive it.
 *
 * `npm pack` → a clean directory → `npm install <tarball>` → import of each node subpath,
 * `zaytra/tsconfig` (`tsc --showConfig` and typecheck of a file importing a subpath),
 * `zaytra/eslint` (rules fire on violations), the `zaytra` bin (it runs `@zaytra/cli` inside and
 * outside the project). The exact `@zaytra/cli` version it depends on is built and installed from its
 * tarball, because that version may not be published yet. The tarball size and the file list
 * are written to `.build/pack-report.json`.
 *
 * `--runtime` additionally starts `zaytra-runtime` in `backend` mode and waits for `/ready`.
 * It needs a DB with applied migrations (`yarn zaytra db migrate`) and the platform environment:
 * the config is taken from `ZAYTRA_SMOKE_CONFIG` (the monorepo `zaytra.yml` by default), variables from
 * `ZAYTRA_SMOKE_ENV_FILE` (`.env` at the root by default). Keys missing from the file
 * are generated for a single run (`ephemeralSecrets`), so `.env.example` is enough in CI.
 */

import { execFileSync, spawn } from "node:child_process";
import { generateKeyPairSync, randomBytes } from "node:crypto";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { parse as parseYaml } from "yaml";

const packageDir = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const rootDir = resolve(packageDir, "../..");
const args = new Set(process.argv.slice(2));

/** Tarball size budget (R4); the admin shell (phase 5) will increase it. */
const TARBALL_BUDGET_BYTES = 15 * 1024 * 1024;

interface PackResult {
  readonly filename: string;
  readonly size: number;
  readonly unpackedSize: number;
  readonly entryCount: number;
  readonly files: readonly { path: string; size: number }[];
}

function run(command: string, commandArgs: readonly string[], cwd: string): string {
  return execFileSync(command, commandArgs, {
    cwd,
    encoding: "utf8",
    stdio: ["ignore", "pipe", "inherit"],
    env: { ...process.env, npm_config_update_notifier: "false", npm_config_fund: "false" },
  });
}

function step(message: string): void {
  console.log(`\n▶ ${message}`);
}

function pack(outDir: string): PackResult {
  step("npm pack");
  const [result] = JSON.parse(
    run("npm", ["pack", "--json", "--pack-destination", outDir], packageDir),
  ) as PackResult[];
  const report = {
    filename: result!.filename,
    size: result!.size,
    unpackedSize: result!.unpackedSize,
    entryCount: result!.entryCount,
    files: result!.files.map((file) => file.path).sort(),
  };
  mkdirSync(join(packageDir, ".build"), { recursive: true });
  writeFileSync(
    join(packageDir, ".build", "pack-report.json"),
    `${JSON.stringify(report, null, 2)}\n`,
  );
  const mib = (bytes: number) => `${(bytes / 1024 / 1024).toFixed(2)} MiB`;
  console.log(
    `  ${report.filename}: ${mib(report.size)} packed, ${mib(report.unpackedSize)} unpacked, ${report.entryCount} files`,
  );
  if (result!.size > TARBALL_BUDGET_BYTES) {
    throw new Error(`Tarball exceeds budget ${mib(TARBALL_BUDGET_BYTES)}`);
  }
  for (const forbidden of ["node_modules/", "src/", "scripts/", ".build/", "api/"]) {
    const leaked = report.files.filter((file) => file.startsWith(forbidden));
    if (leaked.length > 0) {
      throw new Error(`Tarball contains ${forbidden}: ${leaked.join(", ")}`);
    }
  }
  // `zaytra specs sync` writes these into customer projects.
  for (const required of [
    "dist/services/billing/runtime.js",
    "dist/services/billing/declaration.json",
    "dist/services/billing/declaration.meta.json",
    "dist/services/billing/migrations/domains/0000_foundation/0000_foundation__schema.sql",
    "dist/services/billing/schema/billing.graphql",
    "dist/services/billing/schema-ops/billing.graphql",
    "dist/specs/canonical/services/billing/index.md",
    "dist/specs/AGENTS.md",
    "dist/specs/docs/AGENTS.md",
    "dist/specs/schema/spec.schema.json",
  ]) {
    if (!report.files.includes(required)) {
      throw new Error(`Tarball is missing ${required}`);
    }
  }
  if (!report.files.some((file) => file.startsWith("dist/specs/canonical/"))) {
    throw new Error("Tarball is missing the platform specs in dist/specs/canonical/");
  }
  return result!;
}

function exportedSubpaths(): { node: string[]; all: string[] } {
  const manifest = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8")) as {
    exports: Record<string, unknown>;
  };
  const all = Object.keys(manifest.exports).map((key) => key.slice(2));
  // `zaytra/admin` is a browser SDK: its shared packages (React, Apollo) are installed only by a project with modules.
  const node = Object.entries(manifest.exports)
    .filter(([key, target]) => typeof target === "object" && key !== "./admin")
    .map(([key]) => key.slice(2));
  return { node, all };
}

/** The `@zaytra/cli` tarball that the `zaytra` package depends on (`yarn pack` resolves `workspace:`). */
function packCli(outDir: string): string {
  step("@zaytra/cli build and pack");
  const tarball = join(outDir, "zaytra-cli.tgz");
  run("yarn", ["workspace", "@zaytra/cli", "build"], rootDir);
  run("yarn", ["workspace", "@zaytra/cli", "pack", "--out", tarball], rootDir);
  return tarball;
}

function install(projectDir: string, tarball: string, cliTarball: string): void {
  step(`npm install ${tarball} ${cliTarball}`);
  writeFileSync(
    join(projectDir, "package.json"),
    `${JSON.stringify({ name: "zaytra-smoke", private: true, type: "module" }, null, 2)}\n`,
  );
  const devTools = JSON.parse(readFileSync(join(packageDir, "package.json"), "utf8"))
    .devDependencies as Record<string, string>;
  // npm 10 (shipped with Node 22) fails on the better-auth peer set with
  // `Cannot read properties of null (reading 'edgesOut')`; npm 11 installs it normally.
  run(
    "npx",
    [
      "--yes",
      "npm@^11",
      "install",
      "--no-audit",
      tarball,
      cliTarball,
      `typescript@${devTools.typescript}`,
      `eslint@${devTools.eslint}`,
      `@types/node@${devTools["@types/node"]}`,
    ],
    projectDir,
  );
}

function importSubpaths(projectDir: string, subpaths: readonly string[]): void {
  step("import every node subpath");
  for (const subpath of subpaths) {
    const output = run(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `const m = await import("zaytra/${subpath}"); console.log(Object.keys(m).length);`,
      ],
      projectDir,
    ).trim();
    console.log(`  zaytra/${subpath}: ${output} exports`);
  }
}

/**
 * `npx zaytra` runs the CLI: in the project through `node_modules/.bin/zaytra` (either package may own
 * the link), outside it through the bin of the installed `zaytra` package.
 */
function checkCliBin(projectDir: string, outsideDir: string): void {
  step("zaytra bin");
  const cliVersion = (
    JSON.parse(
      readFileSync(join(projectDir, "node_modules", "@zaytra", "cli", "package.json"), "utf8"),
    ) as { version: string }
  ).version;
  const runs = [
    {
      label: "npx zaytra in the project",
      command: "npx",
      args: ["zaytra", "--version"],
      cwd: projectDir,
    },
    {
      label: "zaytra package bin outside the project",
      command: process.execPath,
      args: [join(projectDir, "node_modules", "zaytra", "dist", "bin", "zaytra.js"), "--version"],
      cwd: outsideDir,
    },
  ];
  for (const { label, command, args: commandArgs, cwd } of runs) {
    const output = run(command, commandArgs, cwd).trim();
    if (output !== cliVersion) {
      throw new Error(
        `${label} printed "${output}" instead of the @zaytra/cli version ${cliVersion}`,
      );
    }
    console.log(`  ${label}: ${output}`);
  }
}

function checkTypescript(projectDir: string): void {
  step("zaytra/tsconfig and bundled declarations");
  mkdirSync(join(projectDir, "src"), { recursive: true });
  writeFileSync(
    join(projectDir, "tsconfig.json"),
    `${JSON.stringify({ extends: "zaytra/tsconfig", include: ["src"] }, null, 2)}\n`,
  );
  writeFileSync(
    join(projectDir, "src", "index.ts"),
    [
      'import { Inject, Injectable } from "@nestjs/common";',
      'import { emitEvent } from "zaytra/runtime";',
      'import { DBOS } from "zaytra/dbos";',
      'import { getServiceConfig, type ServiceDeclaration } from "zaytra/config";',
      'import { registerGlobalIdTypes } from "zaytra/graphql";',
      'import { defineAppManifest } from "zaytra/app-sdk";',
      'import type { PublicEventMap } from "zaytra/events";',
      'import { LocaleCode } from "zaytra/reference-data";',
      'import zaytraEslint from "zaytra/eslint";',
      "",
      "export const declaration: ServiceDeclaration | undefined = undefined;",
      'export type ProjectUpdated = PublicEventMap["projectUpdated"];',
      "export const references = [emitEvent, DBOS, getServiceConfig, registerGlobalIdTypes, defineAppManifest, LocaleCode, zaytraEslint];",
      "",
      "class Clock {}",
      "",
      "@Injectable()",
      "export class Example {",
      "  constructor(@Inject(Clock) readonly clock: Clock) {}",
      "}",
      "",
    ].join("\n"),
  );
  // One declaration per internal type: augmentation via one subpath is visible to the types of another, classes
  // from different subpaths are compatible, and a type-only export cannot be imported as a value.
  writeFileSync(
    join(projectDir, "src", "shared-types.ts"),
    [
      'import type { ResourceName } from "zaytra/rbac";',
      'import type { AuthorizeOptions } from "zaytra/runtime";',
      'import type { GlobalIdType } from "zaytra/graphql";',
      'import { DBOS as DbosFromDbos } from "zaytra/dbos";',
      'import { DBOS as DbosFromWorkflow } from "zaytra/workflow";',
      'import type { WorkflowQueue } from "zaytra/dbos";',
      'import * as dbosModule from "zaytra/dbos";',
      "",
      'declare module "zaytra/rbac" {',
      '  interface RbacResourceRegistry { "project.invoices": true }',
      "}",
      'declare module "zaytra/graphql" {',
      "  interface GlobalIdTypeRegistry { Invoice: true }",
      "}",
      "",
      'export const resource: ResourceName = "project.invoices";',
      'export const authorized: AuthorizeOptions["resource"] = "project.invoices";',
      'export const globalId: GlobalIdType = "Invoice";',
      "export const dbos: typeof DbosFromDbos = DbosFromWorkflow;",
      "export type Queue = WorkflowQueue;",
      "// @ts-expect-error WorkflowQueue is exported as a type only",
      "export const queueValue = dbosModule.WorkflowQueue;",
      "",
    ].join("\n"),
  );
  const config = JSON.parse(run("npx", ["tsc", "--showConfig"], projectDir)) as {
    compilerOptions: { moduleResolution?: string };
  };
  console.log(`  tsc --showConfig: moduleResolution=${config.compilerOptions.moduleResolution}`);
  run("npx", ["tsc", "--noEmit"], projectDir);
  console.log("  tsc --noEmit: ok");
}

function checkEslint(projectDir: string): void {
  step("zaytra/eslint");
  writeFileSync(join(projectDir, "eslint.config.js"), 'export { default } from "zaytra/eslint";\n');
  mkdirSync(join(projectDir, "lint"), { recursive: true });
  writeFileSync(
    join(projectDir, "lint", "violations.ts"),
    [
      'import { DBOS } from "@dbos-inc/dbos-sdk";',
      'import { Kernel } from "@zaytra/service-runtime";',
      'import { Injectable } from "@nestjs/common";',
      "",
      "@Injectable()",
      "export class Missing {",
      "  constructor(readonly kernel: Kernel) {}",
      "}",
      "export const workflow = DBOS;",
      "",
    ].join("\n"),
  );
  let output = "";
  try {
    run("npx", ["eslint", "--format", "json", "lint/violations.ts"], projectDir);
  } catch (error) {
    output = String((error as { stdout?: string }).stdout ?? "");
  }
  const [result] = JSON.parse(output || "[]") as { messages: { ruleId: string }[] }[];
  const rules = new Set(result?.messages.map((message) => message.ruleId));
  for (const rule of ["no-restricted-imports", "zaytra/explicit-inject"]) {
    if (!rules.has(rule)) {
      throw new Error(`zaytra/eslint did not report ${rule}: ${output}`);
    }
  }
  console.log(`  violations reported: ${[...rules].sort().join(", ")}`);
  run("npx", ["eslint", "src/index.ts"], projectDir);
  console.log("  clean file: ok");
}

/** dotenv expands `\n` only in double quotes, and reads everything else literally in single quotes. */
function dotenvValue(value: string): string {
  return value.includes("\n") ? `"${value.replaceAll("\n", "\\n")}"` : `'${value}'`;
}

/** Platform secrets needed for startup; the values live only in the smoke test directory. */
function ephemeralSecrets(): Record<string, string> {
  const { privateKey, publicKey } = generateKeyPairSync("ed25519");
  const kid = "smoke";
  const secret = () => randomBytes(32).toString("base64");
  return {
    ADMIN_AUTH_CLIENT_SECRET: randomBytes(32).toString("base64url"),
    ADMIN_CONTEXT_RESOLVER_INTERNAL_TOKEN: randomBytes(32).toString("base64url"),
    ADMIN_CONTEXT_ACTIVE_KID: kid,
    ADMIN_CONTEXT_PRIVATE_KEY: privateKey.export({ type: "pkcs8", format: "pem" }).toString(),
    ADMIN_CONTEXT_PUBLIC_KEYS: JSON.stringify({
      [kid]: publicKey.export({ type: "spki", format: "pem" }).toString(),
    }),
    IAM_APPLICATION_AUTH_ACTIVE_KEY_VERSION: "1",
    IAM_APPLICATION_AUTH_ROOT_KEYS: JSON.stringify({ 1: secret() }),
    SMTP_CREDENTIAL_MASTER_KEY: `base64:${secret()}`,
  };
}

async function checkRuntime(projectDir: string): Promise<void> {
  step("zaytra-runtime ZAYTRA_MODE=backend");
  const configSource = resolve(rootDir, process.env.ZAYTRA_SMOKE_CONFIG ?? "zaytra.yml");
  copyFileSync(configSource, join(projectDir, "zaytra.yml"));
  const envFile = resolve(rootDir, process.env.ZAYTRA_SMOKE_ENV_FILE ?? ".env");
  const env = existsSync(envFile) ? readFileSync(envFile, "utf8") : "";
  const declared = new Set(
    env
      .split("\n")
      .map((line) => /^([A-Z][A-Z0-9_]*)=/.exec(line)?.[1])
      .filter(Boolean),
  );
  const generated = Object.entries(ephemeralSecrets()).filter(([name]) => !declared.has(name));
  writeFileSync(
    join(projectDir, ".env"),
    [env, ...generated.map(([name, value]) => `${name}=${dotenvValue(value)}`), ""].join("\n"),
  );
  const config = parseYaml(readFileSync(configSource, "utf8")) as {
    global: { runtime: string };
    runtimes: Record<string, { health_port: number }>;
  };
  const healthPort = config.runtimes[config.global.runtime]!.health_port;
  const child = spawn(join(projectDir, "node_modules", ".bin", "zaytra-runtime"), [], {
    cwd: projectDir,
    stdio: "inherit",
    env: { ...process.env, ZAYTRA_MODE: "backend", CONFIG_FILE: "zaytra.yml" },
  });
  const exited = new Promise<number | null>((resolveExit) => child.once("exit", resolveExit));
  const deadline = Date.now() + 180_000;
  try {
    while (Date.now() < deadline) {
      if (child.exitCode !== null) {
        throw new Error(`zaytra-runtime exited with ${child.exitCode}`);
      }
      const ready = await fetch(`http://127.0.0.1:${healthPort}/ready`)
        .then((response) => response.status === 200 || response.status === 204)
        .catch(() => false);
      if (ready) {
        console.log(`  /ready on port ${healthPort}: ok`);
        return;
      }
      await new Promise((wait) => setTimeout(wait, 1000));
    }
    throw new Error("zaytra-runtime did not become ready in 180s");
  } finally {
    child.kill("SIGTERM");
    await exited;
  }
}

async function main() {
  if (!existsSync(join(packageDir, "dist", "platform.json"))) {
    throw new Error("Build the package first: yarn workspace zaytra build");
  }
  const workDir = mkdtempSync(join(tmpdir(), "zaytra-smoke-"));
  const projectDir = join(workDir, "project");
  mkdirSync(projectDir);
  try {
    const packed = pack(workDir);
    install(projectDir, join(workDir, packed.filename), packCli(workDir));
    const { node } = exportedSubpaths();
    importSubpaths(projectDir, node);
    step("public workflow exports");
    run(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import assert from "node:assert/strict";
      import * as workflow from "zaytra/workflow";
      import { DBOS } from "zaytra/dbos";
      assert.equal(workflow.DBOS, DBOS);
      for (const name of ["guardTransactionCommit", "registerTransactionErrorSerialization", "withoutDeadlockRetries"]) {
        assert(!(name in workflow), "Unexpected internal workflow export " + name);
      }
    `,
      ],
      projectDir,
    );
    step("SC-f8y2 embedded Billing service");
    writeFileSync(join(projectDir, "zaytra.yml"), "services: {}\n");
    run(
      process.execPath,
      [
        "--input-type=module",
        "-e",
        `
      import assert from "node:assert/strict";
      import {readFileSync} from "node:fs";
      import {resolve} from "node:path";
      import {pathToFileURL} from "node:url";
      const dist = resolve("node_modules/zaytra/dist");
      const {services} = JSON.parse(readFileSync(resolve(dist, "platform.json"), "utf8"));
      const unit = services.billing;
      assert.equal(unit.migrations.schema, "billing");
      assert.equal(unit.subgraph.name, "billing-admin");
      assert.equal(unit.opsSubgraph.name, "billing-ops");
      const runtime = await import(pathToFileURL(resolve(dist, unit.entry)));
      const declaration = runtime.loadGeneratedDeclaration(resolve(dist, unit.assets));
      assert.equal(declaration.contributions.adminUi[0].module, "billing");
      const definition = await runtime.loadServiceDefinition();
      assert.equal(await definition.options.services.billing.create({config:{}}), null);
      for (const workflow of definition.workflows) assert.equal(typeof await workflow.load(), "function");
    `,
      ],
      projectDir,
    );
    checkCliBin(projectDir, workDir);
    checkTypescript(projectDir);
    checkEslint(projectDir);
    if (args.has("--runtime")) {
      await checkRuntime(projectDir);
    }
    console.log("\n✅ zaytra smoke test passed");
  } finally {
    if (!args.has("--keep")) {
      rmSync(workDir, { recursive: true, force: true });
    } else {
      console.log(`Kept ${workDir}`);
    }
  }
}

await main();
