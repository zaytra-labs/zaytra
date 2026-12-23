import { execFileSync } from "node:child_process";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";

const marker = "deploy/framework/runtime/launch.cjs";

function ascend(start: string): string | undefined {
  let current = resolve(start);
  while (!existsSync(join(current, marker))) {
    const parent = dirname(current);
    if (parent === current) {
      return undefined;
    }
    current = parent;
  }
  return current;
}

/**
 * Where the generator takes the bundle's source data from. In the framework monorepo: the repository root and
 * `deploy/framework/`. On the client side: the project root (the `zaytra.yml` directory) and the copy of
 * `deploy/framework/` in `dist/deploy-framework/` of the installed `@zaytra/cli`.
 */
export interface DeploymentSources {
  readonly root: string;
  readonly framework: boolean;
  /** Directory with `runtime/launch.cjs`, `runtime/swarm-collector.mjs` and `OBSERVABILITY.md`. */
  readonly assets: string;
}

/**
 * The search starts from the location of the generator itself, so that the bundle contents do not depend on
 * the operator's current working directory.
 */
export function findDeploymentSources(
  moduleDirectory: string,
  projectRoot: () => string,
): DeploymentSources {
  const repository = ascend(moduleDirectory) ?? ascend(process.cwd());
  if (repository) {
    return { root: repository, framework: true, assets: join(repository, "deploy/framework") };
  }
  const assets = join(moduleDirectory, "deploy-framework");
  if (!existsSync(join(assets, "runtime/launch.cjs"))) {
    throw new Error(
      "The @zaytra/cli package was built without deploy-framework: reinstall the package",
    );
  }
  return { root: projectRoot(), framework: false, assets };
}

/** Working tree commit: goes into the manifest and links the bundle to the source code. */
export function describeRepository(root: string): { commit: string | null } {
  const git = (args: string[]) =>
    execFileSync("git", args, { cwd: root, encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
  try {
    return { commit: git(["rev-parse", "HEAD"]).trim() };
  } catch {
    return { commit: null };
  }
}
