import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import { ADMIN_SHARED_MODULES, sharedPackageName } from "@zaytra/admin-contract";
import cliPackage from "../../package.json" with { type: "json" };
import builtZaytraPackage from "../../../zaytra/package.json" with { type: "json" };

/**
 * Client project dependency versions. `zaytra` and `@zaytra/cli` are versioned independently: the project gets
 * the running CLI version and the version of the `zaytra` manifest below, whose `@zaytra/cli` dependency is that
 * CLI version. Third-party packages take their range from the same manifest, so project code compiles against the
 * same libraries as the platform.
 */
export const KERNEL_PACKAGES = ["zaytra", "@zaytra/cli"] as const;

/** Set by the `zaytra` bin of the `zaytra` package to its own `package.json` before it runs the CLI. */
export const ZAYTRA_PACKAGE_JSON_ENV = "ZAYTRA_PACKAGE_JSON";

interface ZaytraManifest {
  engines: { node: string };
  version: string;
  dependencies: Record<string, string>;
  devDependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
  peerDependenciesMeta: Record<string, { optional?: boolean }>;
}

function readManifest(path: string): ZaytraManifest {
  return JSON.parse(readFileSync(path, "utf8")) as ZaytraManifest;
}

/** The `zaytra` package installed in the project at `root`, if any. */
function installedZaytraPackage(root: string): ZaytraManifest | undefined {
  try {
    return readManifest(createRequire(join(root, "package.json")).resolve("zaytra/package.json"));
  } catch {
    return undefined;
  }
}

/**
 * The `zaytra` manifest that defines the project versions. In an existing project (`root`) it is the
 * installed `zaytra`, which may be newer than the CLI, so a new unit gets the ranges of the platform
 * the project runs on. For a new project it is the package whose `zaytra` bin runs this CLI (so
 * `npx zaytra create` writes the `zaytra` version that was run) if it requires this CLI version,
 * otherwise the manifest the CLI was built with.
 */
function zaytraPackage(root?: string): ZaytraManifest {
  const installed = root ? installedZaytraPackage(root) : undefined;
  if (installed) {
    return installed;
  }
  const path = process.env[ZAYTRA_PACKAGE_JSON_ENV];
  const running = path ? readManifest(path) : undefined;
  return running?.dependencies?.["@zaytra/cli"] === cliPackage.version
    ? running
    : (builtZaytraPackage as unknown as ZaytraManifest);
}

/** Use the runtime package's Node.js range, including when a newer platform uses this CLI. */
export function projectNodeRange(): string {
  return zaytraPackage().engines.node;
}

/** Required peer dependencies of `zaytra`: process-wide singleton libraries. */
export function requiredPeers(): string[] {
  const { peerDependencies, peerDependenciesMeta } = zaytraPackage();
  return Object.keys(peerDependencies).filter((name) => !peerDependenciesMeta[name]?.optional);
}

/** Packages absent from the `zaytra` manifest: project tools with their own range. */
const PROJECT_TOOLS: Record<string, string> = {
  "@playwright/test": "^1.56.1",
};

/** Version range of a dependency; `root` is the project that gets it, if it already exists. */
export function versionOf(name: string, root?: string): string {
  if (name === "@zaytra/cli") {
    return cliPackage.version;
  }
  if (name === "zaytra") {
    return zaytraPackage(root).version;
  }
  // Development tools are taken from devDependencies: the peer range of `@types/node` (`>=20`) is wider
  // than the version the package is tested with.
  const manifest = zaytraPackage(root);
  const sources = [
    manifest.devDependencies,
    manifest.peerDependencies,
    manifest.dependencies,
    PROJECT_TOOLS,
  ];
  for (const source of sources) {
    const version = source[name];
    if (version) {
      return version;
    }
  }
  throw new Error(`No version is known for dependency "${name}"`);
}

export interface PackageJson {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
  [key: string]: unknown;
}

export function readPackageJson(root: string): PackageJson {
  return JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as PackageJson;
}

export function writePackageJson(root: string, manifest: PackageJson): void {
  writeFileSync(join(root, "package.json"), `${JSON.stringify(manifest, null, 2)}\n`);
}

function sorted(record: Record<string, string>): Record<string, string> {
  return Object.fromEntries(Object.entries(record).sort(([a], [b]) => a.localeCompare(b)));
}

export interface UnitDependencies {
  readonly dependencies?: readonly string[];
  readonly devDependencies?: readonly string[];
}

/**
 * Adds dependencies that the template code imports and returns the added names. Already
 * declared packages are not changed: the project owner chooses the version in the project.
 * `root` is the existing project whose installed `zaytra` gives the ranges.
 */
export function addDependencies(
  manifest: PackageJson,
  required: UnitDependencies,
  root?: string,
): string[] {
  const added: string[] = [];
  for (const field of ["dependencies", "devDependencies"] as const) {
    const names = required[field] ?? [];
    if (names.length === 0) {
      continue;
    }
    const current = { ...manifest[field] };
    for (const name of names) {
      if (!manifest.dependencies?.[name] && !manifest.devDependencies?.[name]) {
        current[name] = versionOf(name, root);
        added.push(name);
      }
    }
    manifest[field] = sorted(current);
  }
  return added;
}

/** Drizzle models and generated GraphQL/Zod types; infrastructure is part of zaytra/service. */
export const SERVICE_DEPENDENCIES: UnitDependencies = {
  dependencies: ["drizzle-orm", "graphql", "zod"],
};

/** An App imports only `zaytra/app-sdk`. */
export const APP_DEPENDENCIES: UnitDependencies = {};

/**
 * Admin module: React and shell libraries are needed for typecheck and the JSX build; at runtime the remote
 * gets their instances from the shell (shared singleton). Every shared module is installed, so the
 * `zaytra/admin` declarations that refer to them (such as the `DataGrid` column types from
 * `ag-grid-community`) resolve instead of degrading to `any`.
 */
export const ADMIN_DEPENDENCIES: UnitDependencies = {
  devDependencies: [
    ...new Set([
      ...ADMIN_SHARED_MODULES.filter((module) => module !== "zaytra/admin").map(sharedPackageName),
      "@graphql-typed-document-node/core",
      "@types/react",
    ]),
  ],
};
