import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import cliPackage from "../../package.json" with { type: "json" };
import zaytraPackage from "../../../zaytra/package.json" with { type: "json" };

/**
 * Client project dependency versions. `zaytra` and `@zaytra/cli` are released under the same version as the CLI;
 * third-party packages take their range from the manifest of the `zaytra` package of the same version, so project
 * code compiles against the same libraries as the platform.
 */
export const KERNEL_PACKAGES = ["zaytra", "@zaytra/cli"] as const;

/** Required peer dependencies of `zaytra`: process-wide singleton libraries. */
export function requiredPeers(): string[] {
  const optional = zaytraPackage.peerDependenciesMeta as Record<string, { optional?: boolean }>;
  return Object.keys(zaytraPackage.peerDependencies).filter((name) => !optional[name]?.optional);
}

/** Packages absent from the `zaytra` manifest: project tools with their own range. */
const PROJECT_TOOLS: Record<string, string> = {
  "@playwright/test": "^1.56.1",
};

export function versionOf(name: string): string {
  if ((KERNEL_PACKAGES as readonly string[]).includes(name)) {
    return cliPackage.version;
  }
  // Development tools are taken from devDependencies: the peer range of `@types/node` (`>=20`) is wider
  // than the version the package is tested with.
  const sources = [
    zaytraPackage.devDependencies,
    zaytraPackage.peerDependencies,
    zaytraPackage.dependencies,
    PROJECT_TOOLS,
  ] as Record<string, string>[];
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
 */
export function addDependencies(manifest: PackageJson, required: UnitDependencies): string[] {
  const added: string[] = [];
  for (const field of ["dependencies", "devDependencies"] as const) {
    const names = required[field] ?? [];
    if (names.length === 0) {
      continue;
    }
    const current = { ...manifest[field] };
    for (const name of names) {
      if (!manifest.dependencies?.[name] && !manifest.devDependencies?.[name]) {
        current[name] = versionOf(name);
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
 * gets their instances from the shell (shared singleton).
 */
export const ADMIN_DEPENDENCIES: UnitDependencies = {
  devDependencies: [
    "@apollo/client",
    "@graphql-typed-document-node/core",
    "@types/react",
    "antd",
    "react",
    "react-dom",
    "react-intl",
  ],
};
