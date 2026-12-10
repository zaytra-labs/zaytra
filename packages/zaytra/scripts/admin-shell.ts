/**
 * Admin shell in the `zaytra` package (ADR "Delivering Zaytra to clients", section "Admin panel").
 *
 * The shell is built once in the monorepo (`admin/`, a separate Yarn project) as a Next standalone and
 * placed in `dist/admin-shell/` without the traced `node_modules`: `npm pack` never includes
 * `node_modules` directories. The application code, including portal packages (`admin-locales/*`,
 * `editorjs-toolbar`, `rich-text`), is bundled into chunks; at startup Node resolves only the packages
 * that Next keeps external. They become `dependencies` of the `zaytra` package and are installed into
 * the client project's `node_modules`.
 *
 * Turbopack loads some externals under hashed aliases (`graphql-<hash>`) through symlinks in
 * `.next/node_modules/`, which `npm pack` drops too; the server chunks are rewritten to require the
 * package names. Absolute paths of the build machine that Next writes into the configuration are
 * replaced with a neutral root.
 */
import { execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  readlinkSync,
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

/** Neutral root that replaces the monorepo path in the shell's serialized Next configuration. */
export const SHELL_BUILD_ROOT = "/zaytra";

/**
 * Hashed Turbopack externals: `.next/node_modules/<alias>` symlinks to `node_modules/<package>`.
 * Returns alias to package name.
 */
export function externalAliases(nodeModulesDir: string): Map<string, string> {
  const aliases = new Map<string, string>();
  if (!existsSync(nodeModulesDir)) {
    return aliases;
  }
  const entries = readdirSync(nodeModulesDir).flatMap((entry) =>
    entry.startsWith("@")
      ? readdirSync(join(nodeModulesDir, entry)).map((name) => `${entry}/${name}`)
      : [entry],
  );
  for (const alias of entries) {
    const target = readlinkSync(join(nodeModulesDir, alias)).replaceAll("\\", "/");
    const index = target.lastIndexOf("node_modules/");
    if (index < 0) {
      throw new Error(`Unexpected Turbopack external ${alias} -> ${target}`);
    }
    aliases.set(alias, target.slice(index + "node_modules/".length));
  }
  return aliases;
}

function textFiles(dir: string, extensions: readonly string[]): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile() && extensions.some((ext) => entry.name.endsWith(ext)))
    .map((entry) => join(entry.parentPath, entry.name));
}

/** Points the server chunks at the package names (and their subpaths) instead of the hashed aliases. */
export function rewriteExternalAliases(serverDir: string, aliases: ReadonlyMap<string, string>) {
  if (aliases.size === 0) {
    return;
  }
  for (const file of textFiles(serverDir, [".js"])) {
    const source = readFileSync(file, "utf8");
    let rewritten = source;
    for (const [alias, name] of aliases) {
      // A subpath import keeps the alias as its first segment: `"graphql-<hash>/language"`.
      rewritten = rewritten
        .replaceAll(`"${alias}"`, `"${name}"`)
        .replaceAll(`"${alias}/`, `"${name}/`);
    }
    for (const alias of aliases.keys()) {
      if (rewritten.includes(alias)) {
        throw new Error(`Turbopack external ${alias} is left unresolved in ${file}`);
      }
    }
    if (rewritten !== source) {
      writeFileSync(file, rewritten);
    }
  }
}

/** Replaces the absolute monorepo path in the shell's text files with {@link SHELL_BUILD_ROOT}. */
export function scrubBuildRoot(shellDir: string, rootDir: string) {
  for (const file of textFiles(shellDir, [".js", ".json"])) {
    const source = readFileSync(file, "utf8");
    if (source.includes(rootDir)) {
      writeFileSync(file, source.replaceAll(rootDir, SHELL_BUILD_ROOT));
    }
  }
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
  const traced = tracedPackages(standaloneDir);
  const aliases = externalAliases(join(standaloneApp, ".next", "node_modules"));
  for (const [alias, name] of aliases) {
    if (!traced.has(name)) {
      throw new Error(`Turbopack external ${alias} targets ${name}, which is not in the trace`);
    }
  }
  rewriteExternalAliases(join(shellDir, ".next", "server"), aliases);
  scrubBuildRoot(shellDir, rootDir);
  // `server.js` and chunks are CommonJS, while the `zaytra` package declares `"type": "module"`.
  writeFileSync(
    join(shellDir, "package.json"),
    `${JSON.stringify({ private: true, type: "commonjs" }, null, 2)}\n`,
  );
  return { dir: shellDir, runtimePackages: shellRuntimePackages(traced) };
}
