import { execa } from "execa";
import { chmodSync, existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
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
import { activateGitHooks } from "../commands/setup.js";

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

/** Install command of the CI workflow for each package manager. */
const CI_INSTALL: Record<PackageManager, string> = {
  npm: "npm ci",
  yarn: "corepack enable && yarn install --immutable",
  pnpm: "corepack enable && pnpm install --frozen-lockfile",
};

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
      // Activates `.githooks` and syncs the platform specs; never fails the install.
      postinstall: "zaytra setup",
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

/**
 * Post-install steps: the rules, the schema and the platform specs of the installed `zaytra`, GraphQL
 * types, the supergraph and admin module operation types. The agent skills are written during the
 * installation by the `postinstall` script (`zaytra setup`), which accepts a `zaytra` version that
 * delivers none.
 */
export const POST_INSTALL_STEPS: readonly (readonly string[])[] = [
  ["specs", "sync"],
  ["codegen"],
  ["schema", "build"],
  ["admin", "codegen"],
];

async function isInsideGitWorkTree(root: string): Promise<boolean> {
  try {
    const { stdout } = await execa("git", ["rev-parse", "--is-inside-work-tree"], { cwd: root });
    return stdout.trim() === "true";
  } catch {
    return false;
  }
}

/**
 * A new git repository with the spec hooks active (`.githooks`). A project created inside
 * an existing repository is left to it: neither a nested repository nor a change to its hooks.
 */
async function initGit(root: string): Promise<"created" | "inside-repository" | "no-git"> {
  try {
    if (await isInsideGitWorkTree(root)) {
      return "inside-repository";
    }
    await execa("git", ["init", "--quiet"], { cwd: root });
    return activateGitHooks(root) ? "created" : "no-git";
  } catch {
    return "no-git";
  }
}

async function runProjectCli(root: string, args: readonly string[]): Promise<void> {
  await execa(join(root, "node_modules", ".bin", "zaytra"), args, { cwd: root, stdio: "inherit" });
}

/**
 * New client project: fixed structure, `zaytra.yml`, `.env` with local keys,
 * docker compose infrastructure, the image Dockerfile, the deployment profile, `specs/`, `AGENTS.md`
 * and `CLAUDE.md` for coding agents, the spec git hooks and the CI workflow running
 * `zaytra validate`. After installing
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

  renderTemplate(templatePath("project"), root, {
    name,
    installCommand: CI_INSTALL[packageManager],
  });
  for (const hook of ["pre-commit", "commit-msg"]) {
    chmodSync(join(root, ".githooks", hook), 0o755);
  }
  writePackageJson(root, projectPackageJson(name, options));
  const { ADMIN_AUTH_ACTIVE_COOKIE_KID, ADMIN_AUTH_COOKIE_KEYS, ...runtime } = developmentSecrets();
  const privateFile = { mode: 0o600, flag: "wx" };
  writeFileSync(
    join(root, ".env"),
    renderDotenv(readFileSync(join(root, ".env.example"), "utf8"), runtime),
    privateFile,
  );
  // Only the Admin server loads this file. IAM shares the client secret, never the cookie key.
  writeFileSync(
    join(root, ".env.admin"),
    renderDotenv("", {
      ADMIN_AUTH_CLIENT_SECRET: runtime.ADMIN_AUTH_CLIENT_SECRET!,
      ADMIN_AUTH_ACTIVE_COOKIE_KID: ADMIN_AUTH_ACTIVE_COOKIE_KID!,
      ADMIN_AUTH_COOKIE_KEYS: ADMIN_AUTH_COOKIE_KEYS!,
    }),
    privateFile,
  );
  writePackageManagerConfig(root, packageManager);
  log(`Created ${options.template} project in ${root}`);
  const git = await initGit(root);
  if (git === "created") {
    log("Git repository with hooks from .githooks (spec checks before a commit)");
  } else if (git === "inside-repository") {
    log(
      "The directory is inside another git repository: its hooks are not changed; run the spec checks of .githooks from that repository's hooks",
    );
  }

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
