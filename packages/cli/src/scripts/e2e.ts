/**
 * Project E2E by convention, without its own configuration files:
 *
 * - scenarios are `e2e/**\/*.spec.ts` (Playwright, `@playwright/test` in the project's devDependencies);
 * - GraphQL documents are `e2e/**\/*.graphql`, operation types are written to `e2e/__generated__/graphql.ts`
 *   from the project supergraph (`zaytra schema build`);
 * - `baseURL` is the admin gateway from the configuration (`ZAYTRA_E2E_BASE_URL` overrides it).
 */

import { generate } from "@graphql-codegen/cli";
import { execa } from "execa";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";
import { parseConfigYaml } from "@zaytra/service-config";
import { E2E_DIR, E2E_IGNORE, E2E_TEST_MATCH } from "../e2e-conventions.js";
import { getProject, supergraphPath, type Project } from "../project.js";

export const E2E_GENERATED_FILE = `${E2E_DIR}/__generated__/graphql.ts`;

export interface E2eTestOptions {
  grep?: string;
  headed?: boolean;
  debug?: boolean;
  workers?: number;
  retries?: number;
  reporter?: string;
  updateSnapshots?: boolean;
}

function e2eDir(project: Project): string {
  const directory = join(project.root, E2E_DIR);
  if (!existsSync(directory)) {
    throw new Error(`E2E directory not found: ${directory}`);
  }
  return directory;
}

/** Project admin gateway: scenarios reach the API through it. */
function gatewayUrl(project: Project): string {
  if (process.env.ZAYTRA_E2E_BASE_URL) {
    return process.env.ZAYTRA_E2E_BASE_URL;
  }
  const configFile = process.env.CONFIG_FILE || "zaytra.yml";
  const config = parseConfigYaml(readFileSync(join(project.root, configFile), "utf8")) as {
    gateway?: { admin?: { port?: number } };
  };
  const port = config.gateway?.admin?.port;
  if (!port) {
    throw new Error(`gateway.admin.port is not configured in ${configFile}`);
  }
  return `http://localhost:${port}`;
}

/** Playwright CLI from the project dependencies: the runner version and `@playwright/test` match. */
function playwrightCli(project: Project): string {
  try {
    const require = createRequire(join(project.root, "package.json"));
    return join(dirname(require.resolve("@playwright/test/package.json")), "cli.js");
  } catch {
    throw new Error("@playwright/test is not installed; add it to devDependencies of the project");
  }
}

/** Playwright configuration by convention; the file in `.zaytra/` is not edited. */
function writePlaywrightConfig(project: Project): string {
  const directory = join(project.root, ".zaytra", "e2e");
  mkdirSync(directory, { recursive: true });
  const file = join(directory, "playwright.config.mjs");
  const config = {
    testDir: e2eDir(project),
    testMatch: E2E_TEST_MATCH,
    testIgnore: E2E_IGNORE,
    outputDir: join(directory, "results"),
    use: { baseURL: gatewayUrl(project) },
  };
  writeFileSync(file, `export default ${JSON.stringify(config, null, 2)};\n`);
  return file;
}

export async function runE2eTests(
  paths: readonly string[],
  options: E2eTestOptions,
  project = getProject(),
) {
  const args = [playwrightCli(project), "test", "--config", writePlaywrightConfig(project)];
  args.push(...paths);
  if (options.grep) {
    args.push("--grep", options.grep);
  }
  if (options.headed) {
    args.push("--headed");
  }
  if (options.debug) {
    args.push("--debug");
  }
  if (options.workers !== undefined) {
    args.push("--workers", String(options.workers));
  }
  if (options.retries !== undefined) {
    args.push("--retries", String(options.retries));
  }
  if (options.reporter) {
    args.push("--reporter", options.reporter);
  }
  if (options.updateSnapshots) {
    args.push("--update-snapshots");
  }
  await execa(process.execPath, args, { cwd: project.root, stdio: "inherit" });
}

/** Operation types and `TypedDocumentNode` for the scenarios' GraphQL documents. */
export async function runE2eCodegen() {
  const project = getProject();
  const directory = e2eDir(project);
  const supergraph = supergraphPath(project);
  if (!existsSync(supergraph)) {
    throw new Error(`Supergraph not found: ${supergraph}; run zaytra schema build first`);
  }
  await generate(
    {
      cwd: project.root,
      overwrite: true,
      silent: true,
      schema: supergraph,
      documents: join(directory, "**/*.graphql"),
      generates: {
        [join(project.root, E2E_GENERATED_FILE)]: {
          plugins: ["typescript", "typescript-operations", "typed-document-node"],
          config: {
            onlyOperationTypes: true,
            useTypeImports: true,
            defaultScalarType: "unknown",
            scalars: {
              BigInt: "string",
              DateTime: "string",
              Decimal: "string",
              Email: "string",
              JSON: "Record<string, unknown>",
              URL: "string",
            },
          },
        },
      },
    },
    true,
  );
  console.log(`✅ ${E2E_GENERATED_FILE}`);
}
