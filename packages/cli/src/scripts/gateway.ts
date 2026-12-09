/**
 * Federation gateway: `hive-gateway` with the compiled JS config and the project supergraph
 * (`.zaytra/build/supergraph-admin.graphql`). In the framework monorepo the config is built from
 * `infra/federation`, on the client side it is taken from `dist/gateway/` of the installed `zaytra`.
 */

import { spawn, ChildProcess } from "child_process";
import { existsSync, readFileSync } from "fs";
import { build } from "esbuild";
import { createRequire } from "module";
import { dirname, join } from "path";
import { parseConfigYaml } from "@zaytra/service-config";
import { getProject, supergraphPath, type Project } from "../project.js";

type GatewayType = "admin";

interface GatewayConfig {
  admin: { port: number; access_resolver_url?: string };
}

interface Config {
  gateway: GatewayConfig;
}

function loadConfig(project: Project): Config {
  loadLocalEnvironment(project.root);
  const configFile = process.env.CONFIG_FILE || "zaytra.yml";
  const configPath = join(project.root, configFile);

  if (!existsSync(configPath)) {
    throw new Error(`${configFile} not found at ${configPath}`);
  }

  const content = readFileSync(configPath, "utf-8");
  return parseConfigYaml(content) as Config;
}

function loadLocalEnvironment(rootDir: string): void {
  const localEnvPath = join(rootDir, ".env");
  if (existsSync(localEnvPath)) {
    process.loadEnvFile(localEnvPath);
  }
}

/** The `hive-gateway` binary from the gateway dependencies (or the `zaytra` package), without `npx` and a shell. */
function hiveGatewayBin(packageDir: string): string {
  const require = createRequire(join(packageDir, "package.json"));
  const manifest = require.resolve("@graphql-hive/gateway/package.json");
  const { bin } = JSON.parse(readFileSync(manifest, "utf-8")) as { bin: Record<string, string> };
  return join(dirname(manifest), bin["hive-gateway"]!);
}

/**
 * The gateway config is compiled to JS the same way as in the `zaytra` package (`dist/gateway/`): Hive
 * loads a ready module and does not transpile TypeScript at startup.
 */
export async function buildGatewayConfig(federationDir: string, type: GatewayType): Promise<void> {
  await build({
    entryPoints: [join(federationDir, `gateway-${type}.config.ts`)],
    outfile: gatewayConfigFile(federationDir, type),
    bundle: true,
    platform: "node",
    format: "esm",
    packages: "external",
    sourcemap: true,
    logLevel: "warning",
  });
}

function gatewayConfigFile(federationDir: string, type: GatewayType): string {
  return join(federationDir, "dist", `gateway-${type}.config.js`);
}

interface GatewayRuntime {
  readonly bin: string;
  readonly config: string;
}

/** Gateway binary and config: from the monorepo's `infra/federation` or from the `zaytra` package. */
async function gatewayRuntime(project: Project): Promise<GatewayRuntime> {
  if (project.packageDir) {
    return {
      bin: hiveGatewayBin(project.packageDir),
      config: join(project.packageDir, "dist", "gateway", "gateway-admin.config.js"),
    };
  }
  const federationDir = join(project.root, "infra", "federation");
  await buildGatewayConfig(federationDir, "admin");
  return {
    bin: hiveGatewayBin(federationDir),
    config: gatewayConfigFile(federationDir, "admin"),
  };
}

function startGateway(
  runtime: GatewayRuntime,
  supergraph: string,
  port: number,
  cwd: string,
  environment?: NodeJS.ProcessEnv,
): ChildProcess {
  console.log(`🚀 Starting admin gateway on port ${port}...`);

  const child = spawn(
    process.execPath,
    [runtime.bin, "supergraph", supergraph, "-p", String(port), "-c", runtime.config],
    {
      cwd,
      stdio: "inherit",
      env: { ...process.env, ...environment },
    },
  );

  child.on("error", (err) => {
    console.error(`❌ admin gateway error:`, err.message);
  });

  return child;
}

export async function runGateway() {
  const project = getProject();
  const config = loadConfig(project);
  const supergraph = supergraphPath(project);

  const processes: ChildProcess[] = [];

  try {
    if (!existsSync(supergraph)) {
      throw new Error(`Supergraph not found: ${supergraph}\nRun 'zaytra schema build' first`);
    }
    console.log(`Admin gateway: http://localhost:${config.gateway.admin.port}/graphql\n`);
    processes.push(
      startGateway(
        await gatewayRuntime(project),
        supergraph,
        config.gateway.admin.port,
        project.root,
        {
          ADMIN_CONTEXT_RESOLVER_URL: config.gateway.admin.access_resolver_url,
        },
      ),
    );

    // Handle graceful shutdown
    const shutdown = () => {
      console.log("\n🛑 Shutting down gateways...");
      for (const proc of processes) {
        proc.kill("SIGTERM");
      }
      process.exit(0);
    };

    process.on("SIGINT", shutdown);
    process.on("SIGTERM", shutdown);

    // Wait for all processes
    await Promise.all(
      processes.map(
        (proc) =>
          new Promise<void>((resolve) => {
            proc.on("exit", () => resolve());
          }),
      ),
    );
  } catch (error: any) {
    console.error(`❌ ${error.message}`);
    process.exit(1);
  }
}
