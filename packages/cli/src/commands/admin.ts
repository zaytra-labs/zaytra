import { existsSync } from "node:fs";
import { join, relative } from "node:path";
import chalk from "chalk";
import ora from "ora";
import { buildAdminModules, platformUnitNames, type AdminBuildContext } from "../admin/build.js";
import { generateAdminDocuments } from "../admin/codegen.js";
import { ADMIN_DEV_DEFAULT_PORT, ADMIN_WORK_DIR } from "../admin/conventions.js";
import { startAdminDev } from "../admin/dev.js";
import { getProject, supergraphPath } from "../project.js";
import { discoverProjectUnits } from "../project-units.js";

/** Admin module owners: project and platform units (from `platform.json`). */
function buildContext(): AdminBuildContext {
  const project = getProject();
  const units = discoverProjectUnits(project);
  const platform = platformUnitNames(project.platformManifest);
  return {
    root: project.root,
    buildDir: project.buildDir,
    framework: project.framework,
    workDir: join(project.root, ADMIN_WORK_DIR),
    services: new Set([
      ...platform.services,
      ...units.filter((unit) => unit.kind === "service").map((unit) => unit.name),
    ]),
    apps: new Set([
      ...platform.apps,
      ...units.filter((unit) => unit.kind === "app").map((unit) => unit.name),
    ]),
  };
}

export async function adminBuildCommand() {
  console.log(chalk.cyan("\n🧩 Admin modules build\n"));
  const context = buildContext();
  const spinner = ora("Building admin modules...").start();
  try {
    const result = await buildAdminModules(context, (message) => {
      spinner.text = message;
    });
    spinner.succeed(
      `${result.entries.length} admin module(s) → ${relative(context.root, result.extensionsFile)}`,
    );
    for (const entry of result.entries) {
      console.log(chalk.gray(`  ${entry.module}: ${entry.remote.contentHash}`));
    }
  } catch (error) {
    spinner.fail("Admin modules build failed");
    throw error;
  }
}

interface AdminDevCommandOptions {
  port?: string;
  origin?: string;
}

export async function adminDevCommand(options: AdminDevCommandOptions) {
  console.log(chalk.cyan("\n🧩 Admin modules dev server\n"));
  const context = buildContext();
  const port = options.port ? Number.parseInt(options.port, 10) : ADMIN_DEV_DEFAULT_PORT;
  const session = await startAdminDev(context, {
    port,
    ...(options.origin ? { origin: options.origin } : {}),
    log: (message) => console.log(chalk.gray(message)),
    error: (message) => console.error(chalk.red(message)),
  });
  console.log(chalk.green(`Serving admin modules at ${session.origin}`));
  console.log(
    chalk.gray(
      "Dev descriptors: .zaytra/build/admin/extensions.dev.json; " +
        "the API and the shell read them with ZAYTRA_ADMIN_DEV=1 (zaytra dev sets it)",
    ),
  );
  const stop = () => {
    void session.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
}

export async function adminCodegenCommand() {
  console.log(chalk.cyan("\n🔧 Admin GraphQL Codegen\n"));
  const project = getProject();
  const schema = supergraphPath(project);
  if (!existsSync(schema)) {
    throw new Error(`Supergraph not found: ${schema}; run zaytra schema build first`);
  }
  const written = await generateAdminDocuments({
    root: project.root,
    framework: project.framework,
    schema,
  });
  if (written.length === 0) {
    console.log(chalk.gray("No *.graphql documents in admin modules"));
  }
  for (const file of written) {
    console.log(`✅ ${file}`);
  }
}
