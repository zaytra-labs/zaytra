import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { globSync } from "glob";

export interface Workspace {
  readonly name: string;
  readonly dir: string;
  readonly manifest: PackageManifest;
}

export interface PackageManifest {
  readonly name: string;
  readonly version?: string;
  readonly dependencies?: Record<string, string>;
  readonly peerDependencies?: Record<string, string>;
  readonly peerDependenciesMeta?: Record<string, { readonly optional?: boolean } | undefined>;
  readonly optionalDependencies?: Record<string, string>;
  readonly devDependencies?: Record<string, string>;
  readonly exports?: Record<string, unknown> | string;
  readonly resolutions?: Record<string, string>;
  readonly workspaces?: readonly string[];
}

export function readManifest(dir: string): PackageManifest {
  return JSON.parse(readFileSync(join(dir, "package.json"), "utf8")) as PackageManifest;
}

/** Monorepo workspaces from the `workspaces` field of the root `package.json`. */
export function listWorkspaces(rootDir: string): Map<string, Workspace> {
  const patterns = readManifest(rootDir).workspaces ?? [];
  const dirs = patterns.flatMap((pattern) =>
    globSync(pattern, { cwd: rootDir, absolute: true }).filter((dir) =>
      existsSync(join(dir, "package.json")),
    ),
  );
  return new Map(
    dirs.map((dir) => {
      const manifest = readManifest(dir);
      return [manifest.name, { name: manifest.name, dir, manifest }];
    }),
  );
}

/** Package name and subpath from a bare import: `@scope/name/sub` → `@scope/name`, `./sub`. */
export function splitSpecifier(specifier: string): { name: string; subpath: string } {
  const parts = specifier.split("/");
  const size = specifier.startsWith("@") ? 2 : 1;
  const rest = parts.slice(size).join("/");
  return { name: parts.slice(0, size).join("/"), subpath: rest ? `./${rest}` : "." };
}

/**
 * Source file of an internal workspace subpath. Internal packages are bundled into `zaytra` from
 * sources, not from their `dist/`: this way a module shared by several subpaths ends up in the bundle
 * once. The `source` condition is selected first, otherwise the `dist/*.js` path is mapped to `src/*.ts`, as
 * the monorepo package builder does.
 */
export function workspaceSource(workspace: Workspace, subpath: string): string {
  const exportsField = workspace.manifest.exports;
  const entry =
    typeof exportsField === "string"
      ? subpath === "."
        ? exportsField
        : undefined
      : (exportsField?.[subpath] as string | Record<string, string> | undefined);
  const candidates: string[] = [];
  if (typeof entry === "string") {
    candidates.push(entry);
  } else if (entry) {
    for (const condition of ["source", "import", "default"]) {
      if (entry[condition]) {
        candidates.push(entry[condition]);
      }
    }
  }
  if (!exportsField && subpath === ".") {
    candidates.push("./src/index.ts");
  }
  for (const candidate of candidates) {
    const source = join(
      workspace.dir,
      candidate.replace(/^\.\/dist\//, "./src/").replace(/\.js$/, ".ts"),
    );
    if (/\.tsx?$/.test(source) && existsSync(source)) {
      return source;
    }
  }
  throw new Error(`Cannot resolve source of ${workspace.name}${subpath.slice(1)}`);
}
