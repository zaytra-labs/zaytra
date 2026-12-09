/**
 * Admin shell in the `zaytra` package (ADR "Delivering Zaytra to clients", section "Admin panel").
 *
 * The shell is built once in the monorepo (`admin/`, a separate Yarn project) as a Next standalone and
 * placed in `dist/admin-shell/` without the traced `node_modules`: `npm pack` never includes
 * `node_modules` directories. The application code, including portal packages (`admin-locales/*`,
 * `editorjs-toolbar`, `rich-text`), is bundled into chunks; at startup Node resolves only the packages
 * that Next keeps external. They become `dependencies` of the `zaytra` package and are installed into
 * the client project's `node_modules`.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { PackageManifest } from "./workspaces.js";

export interface AdminShellBuild {
  /** Directory of the built shell: `server.js`, `.next/`, `public/`. */
  readonly dir: string;
  /** Packages that the shell server loads from `node_modules`. */
  readonly runtimePackages: readonly string[];
}

/** Whether the package trace contains code: for `typescript` Next traces only `package.json`. */
function hasTracedCode(dir: string): boolean {
  return readdirSync(dir, { recursive: true, withFileTypes: true }).some(
    (entry) => entry.isFile() && !(entry.parentPath === dir && entry.name === "package.json"),
  );
}

/**
 * Standalone `node_modules` directories: packages found by the Next trace. A package without
 * `package.json` (a partial trace of the bundled `@sentry/nextjs`) or with only that file is not
 * loaded at startup.
 */
export function tracedPackages(standaloneDir: string): Map<string, PackageManifest> {
  const packages = new Map<string, PackageManifest>();
  const roots = [join(standaloneDir, "node_modules"), join(standaloneDir, "admin", "node_modules")];
  for (const root of roots.filter((dir) => existsSync(dir))) {
    for (const entry of readdirSync(root)) {
      const names = entry.startsWith("@")
        ? readdirSync(join(root, entry)).map((name) => `${entry}/${name}`)
        : [entry];
      for (const name of names) {
        const manifest = join(root, name, "package.json");
        if (!packages.has(name) && existsSync(manifest) && hasTracedCode(join(root, name))) {
          packages.set(name, JSON.parse(readFileSync(manifest, "utf8")) as PackageManifest);
        }
      }
    }
  }
  return packages;
}

/**
 * Packages that the shell requires itself: the trace without transitive dependencies of other trace packages.
 * Optional peers (for example `@opentelemetry/api` of `next`) are not required; required peers
 * (`react` of `next`) are declared by the shell itself.
 */
export function shellRuntimePackages(traced: ReadonlyMap<string, PackageManifest>): string[] {
  const transitive = new Set<string>();
  for (const manifest of traced.values()) {
    const optionalPeers = Object.entries(manifest.peerDependenciesMeta ?? {})
      .filter(([, meta]) => meta?.optional)
      .map(([name]) => name);
    for (const name of [
      ...Object.keys(manifest.dependencies ?? {}),
      ...Object.keys(manifest.optionalDependencies ?? {}),
      ...optionalPeers,
    ]) {
      transitive.add(name);
    }
  }
  return [...traced.keys()].filter((name) => !transitive.has(name)).sort();
}

export function buildAdminShell(rootDir: string, distDir: string): AdminShellBuild {
  const adminDir = join(rootDir, "admin");
  const nextDir = join(adminDir, ".next");
  console.log("Building admin shell (next build)");
  rmSync(nextDir, { recursive: true, force: true });
  execFileSync("yarn", ["build:runtime"], {
    cwd: adminDir,
    stdio: "inherit",
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", NEXT_DIST_DIR: ".next" },
  });

  const standaloneDir = join(nextDir, "standalone");
  // `outputFileTracingRoot` is the monorepo root, so the application lies in `standalone/admin/`.
  const standaloneApp = join(standaloneDir, "admin");
  if (!existsSync(join(standaloneApp, "server.js"))) {
    throw new Error(`Next standalone output is missing: ${standaloneApp}/server.js`);
  }
  const shellDir = join(distDir, "admin-shell");
  rmSync(shellDir, { recursive: true, force: true });
  mkdirSync(shellDir, { recursive: true });
  cpSync(join(standaloneApp, "server.js"), join(shellDir, "server.js"));
  cpSync(join(standaloneApp, ".next"), join(shellDir, ".next"), {
    recursive: true,
    filter: (source) => !source.includes("/node_modules") && !source.endsWith("/.next/cache"),
  });
  cpSync(join(nextDir, "static"), join(shellDir, ".next", "static"), { recursive: true });
  cpSync(join(adminDir, "public"), join(shellDir, "public"), { recursive: true });
  // `server.js` and chunks are CommonJS, while the `zaytra` package declares `"type": "module"`.
  writeFileSync(
    join(shellDir, "package.json"),
    `${JSON.stringify({ private: true, type: "commonjs" }, null, 2)}\n`,
  );
  return { dir: shellDir, runtimePackages: shellRuntimePackages(tracedPackages(standaloneDir)) };
}
