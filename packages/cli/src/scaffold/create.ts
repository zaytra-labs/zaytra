import { execa } from "execa";
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { basename, join, resolve } from "node:path";
import {
  KERNEL_PACKAGES,
  addDependencies,
  requiredPeers,
  versionOf,
  writePackageJson,
  type PackageJson,
} from "./dependencies.js";
import { developmentSecrets, renderDotenv } from "./env.js";
import { packageName } from "./naming.js";
import { renderTemplate, templatePath } from "./templates.js";

export const PROJECT_TEMPLATES = ["minimal"] as const;
export type ProjectTemplate = (typeof PROJECT_TEMPLATES)[number];

export const PACKAGE_MANAGERS = ["npm", "yarn", "pnpm"] as const;
export type PackageManager = (typeof PACKAGE_MANAGERS)[number];

export interface CreateProjectOptions {
  readonly template: ProjectTemplate;
  readonly install: boolean;
  readonly packageManager?: PackageManager;
  /** `zaytra` specifier instead of the CLI version, e.g. `file:../zaytra.tgz`. */
  readonly zaytraSpec?: string;
  /** `@zaytra/cli` specifier instead of the CLI version. */
  readonly cliSpec?: string;
  readonly log?: (message: string) => void;
}

export interface CreatedProject {
  readonly root: string;
  readonly name: string;
  readonly packageManager: PackageManager;
  readonly installed: boolean;
}

/** Package manager that ran `create` (`npx`, `pnpm dlx`, `yarn dlx`), otherwise npm. */
export function detectPackageManager(userAgent = process.env.npm_config_user_agent ?? "") {
  const name = userAgent.split("/")[0];
  return (PACKAGE_MANAGERS as readonly string[]).includes(name ?? "")
    ? (name as PackageManager)
    : "npm";
}

function assertEmptyTarget(root: string): void {
  if (existsSync(root) && readdirSync(root).length > 0) {
    throw new Error(`${root} is not empty; choose a new directory`);
  }
}

function projectPackageJson(name: string, options: CreateProjectOptions): PackageJson {
  const manifest: PackageJson = {
    name,
    version: "0.1.0",
    private: true,
    type: "module",
    scripts: {
      dev: "zaytra dev",
      build: "zaytra build",
      codegen: "zaytra codegen",
      migrate: "zaytra db migrate",
      start: "zaytra-runtime",
    },
    engines: { node: ">=22.18" },
  };
  // The CLI is also needed in the image: migrations are run by `zaytra db migrate` from production dependencies.
  addDependencies(manifest, {
    dependencies: [...KERNEL_PACKAGES, ...requiredPeers()],
    devDependencies: ["@types/node", "eslint", "typescript"],
  });
  manifest.dependencies!.zaytra = options.zaytraSpec ?? versionOf("zaytra");
  manifest.dependencies!["@zaytra/cli"] = options.cliSpec ?? versionOf("@zaytra/cli");
  return manifest;
}

/**
 * The `zaytra` package looks up shell and platform dependencies in the project's `node_modules`, so Yarn
 * works with the node-modules linker, and pnpm with a flat tree.
 */
function writePackageManagerConfig(root: string, packageManager: PackageManager): void {
  if (packageManager === "yarn") {
    writeFileSync(join(root, ".yarnrc.yml"), "nodeLinker: node-modules\n");
  }
  if (packageManager === "pnpm") {
    writeFileSync(join(root, ".npmrc"), "node-linker=hoisted\n");
  }
}

/** Post-install steps: GraphQL types, the supergraph and admin module operation types. */
export const POST_INSTALL_STEPS: readonly (readonly string[])[] = [
  ["codegen"],
  ["schema", "build"],
  ["admin", "codegen"],
];

async function runProjectCli(root: string, args: readonly string[]): Promise<void> {
  await execa(join(root, "node_modules", ".bin", "zaytra"), args, { cwd: root, stdio: "inherit" });
}

/**
 * New client project: fixed structure, `zaytra.yml`, `.env` with local keys,
 * docker compose infrastructure, the image Dockerfile and the deployment profile. After installing
 * dependencies types are generated, so the project immediately passes `zaytra db migrate` and
 * `zaytra dev`.
 */
export async function createProject(
  directory: string,
  options: CreateProjectOptions,
): Promise<CreatedProject> {
  const log = options.log ?? (() => {});
  const root = resolve(directory);
  assertEmptyTarget(root);
  const name = packageName(basename(root));
  const packageManager = options.packageManager ?? detectPackageManager();

  renderTemplate(templatePath("project"), root, { name });
  writePackageJson(root, projectPackageJson(name, options));
  writeFileSync(
    join(root, ".env"),
    renderDotenv(readFileSync(join(root, ".env.example"), "utf8"), developmentSecrets()),
  );
  writePackageManagerConfig(root, packageManager);
  log(`Created ${options.template} project in ${root}`);

  if (!options.install) {
    return { root, name, packageManager, installed: false };
  }
  log(`Installing dependencies with ${packageManager}...`);
  await execa(packageManager, ["install"], { cwd: root, stdio: "inherit" });
  for (const step of POST_INSTALL_STEPS) {
    log(`zaytra ${step.join(" ")}`);
    await runProjectCli(root, step);
  }
  return { root, name, packageManager, installed: true };
}
