/**
 * Builds `@zaytra/cli` into a single ESM file. Internal `@zaytra/*` packages are bundled in (the
 * client does not have them), third-party packages stay external and are listed in `dependencies`.
 * `@zaytra/service-config` and `@zaytra/event-contracts` are taken from sources (`zaytra-source`).
 */
import { build } from "esbuild";
import { copyFileSync, cpSync, rmSync } from "node:fs";
import { isBuiltin } from "node:module";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import manifest from "../package.json" with { type: "json" };

const packageDir = join(dirname(fileURLToPath(import.meta.url)), "..");

const { metafile } = await build({
  absWorkingDir: packageDir,
  entryPoints: ["src/cli.ts"],
  outfile: "dist/cli.js",
  bundle: true,
  metafile: true,
  platform: "node",
  format: "esm",
  target: "node22",
  conditions: ["zaytra-source"],
  sourcemap: true,
  logLevel: "warning",
  plugins: [
    {
      name: "external-packages",
      setup(build) {
        build.onResolve({ filter: /^[^./]/ }, (args) =>
          args.path.startsWith("@zaytra/") ? undefined : { path: args.path, external: true },
        );
      },
    },
  ],
});

// Bundled workspaces can add external imports that only resolve inside the monorepo.
const missing = new Set();
for (const output of Object.values(metafile.outputs)) {
  for (const { path, external } of output.imports) {
    if (!external || isBuiltin(path)) {
      continue;
    }
    const name = path
      .split("/")
      .slice(0, path.startsWith("@") ? 2 : 1)
      .join("/");
    if (!Object.hasOwn(manifest.dependencies, name)) {
      missing.add(name);
    }
  }
}
if (missing.size) {
  throw new Error(`Missing CLI dependencies: ${[...missing].toSorted().join(", ")}`);
}

// Apache-2.0 section 4(a): every copy of the package carries the license text.
copyFileSync(join(packageDir, "../../LICENSE"), join(packageDir, "LICENSE"));

// The deployment generator on the client side takes the launcher and bootstrap scripts from the CLI package.
const frameworkDeploy = join(packageDir, "../../deploy/framework");
const deployAssets = join(packageDir, "dist/deploy-framework");
rmSync(deployAssets, { recursive: true, force: true });
cpSync(join(frameworkDeploy, "runtime"), join(deployAssets, "runtime"), { recursive: true });
cpSync(join(frameworkDeploy, "OBSERVABILITY.md"), join(deployAssets, "OBSERVABILITY.md"));
