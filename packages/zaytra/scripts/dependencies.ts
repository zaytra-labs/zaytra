import { existsSync, readFileSync } from "node:fs";
import { builtinModules } from "node:module";
import { dirname, join, relative } from "node:path";
import semver from "semver";
import { readManifest, splitSpecifier, type PackageManifest } from "./workspaces.js";

/** The CLI package that the `zaytra` bin of the package delegates to. */
export const CLI_PACKAGE = "@zaytra/cli";

/**
 * Libraries that need a single instance per process: the `zaytra` package declares them as
 * `peerDependencies`, and the client project pins the versions. `zod` is imported by the schemas that
 * `zaytra codegen` generates in the client project, and they must match the platform schemas.
 */
export const PEER_PACKAGES = [
  "@nestjs/common",
  "@nestjs/core",
  "drizzle-orm",
  "graphql",
  "reflect-metadata",
  "zod",
] as const;

/**
 * Packages whose dependencies are declared not in the package that imports them. The DBOS SDK loads
 * OpenTelemetry, while the versions of those libraries are declared by `@dbos-inc/otel`.
 */
const DECLARATION_FALLBACKS = ["packages/dbos/otel"];

export interface ExternalImport {
  readonly specifier: string;
  readonly importer: string;
}

export interface PackageDependencies {
  readonly dependencies: Record<string, string>;
  peerDependencies: Record<string, string>;
}

const BUILTINS = new Set(builtinModules);

function isBuiltin(specifier: string): boolean {
  return specifier.startsWith("node:") || BUILTINS.has(specifier.split("/")[0]!);
}

function nearestManifestDir(file: string): string {
  for (let dir = dirname(file); ; dir = dirname(dir)) {
    if (existsSync(join(dir, "package.json"))) {
      return dir;
    }
    if (dirname(dir) === dir) {
      throw new Error(`No package.json above ${file}`);
    }
  }
}

/** The package version that Node will load from the importing module's directory. */
function installedVersion(name: string, importer: string): string {
  for (let dir = dirname(importer); ; dir = dirname(dir)) {
    const manifest = join(dir, "node_modules", name, "package.json");
    if (existsSync(manifest)) {
      return (JSON.parse(readFileSync(manifest, "utf8")) as PackageManifest).version!;
    }
    if (dirname(dir) === dir) {
      throw new Error(`${name} is not installed for ${importer}`);
    }
  }
}

function declaredRange(manifest: PackageManifest, name: string): string | undefined {
  return (
    manifest.dependencies?.[name] ??
    manifest.peerDependencies?.[name] ??
    // The `zaytra` package's own code declares what it imports in devDependencies:
    // the package's dependencies are computed by this script.
    (manifest.name === "zaytra" ? manifest.devDependencies?.[name] : undefined)
  );
}

/**
 * `dependencies` and `peerDependencies` of the `zaytra` package from the bundle's external imports. The version is taken from
 * the `package.json` of the workspace whose code imports the package (taking the root `resolutions` into account). If code
 * of different workspaces loads different installed versions of the same package, they cannot coexist in the client's
 * `node_modules`, and the build fails. Importing a package not declared in the importing workspace
 * is also an error.
 */
export function collectDependencies(
  rootDir: string,
  imports: readonly ExternalImport[],
): PackageDependencies {
  const resolutions = readManifest(rootDir).resolutions ?? {};
  const fallbacks = DECLARATION_FALLBACKS.map((dir) => readManifest(join(rootDir, dir)));
  const byPackage = new Map<string, ExternalImport[]>();
  for (const entry of imports) {
    if (isBuiltin(entry.specifier)) {
      continue;
    }
    const { name } = splitSpecifier(entry.specifier);
    byPackage.set(name, [...(byPackage.get(name) ?? []), entry]);
  }

  const errors: string[] = [];
  const dependencies: Record<string, string> = {};
  const peerDependencies: Record<string, string> = {};
  for (const [name, entries] of [...byPackage].sort(([left], [right]) =>
    left.localeCompare(right),
  )) {
    const versions = new Map<string, Set<string>>();
    const ranges = new Set<string>();
    for (const { importer } of entries) {
      const manifestDir = nearestManifestDir(importer);
      const manifest = readManifest(manifestDir);
      const range =
        declaredRange(manifest, name) ??
        fallbacks.map((fallback) => declaredRange(fallback, name)).find(Boolean);
      const owner = relative(rootDir, manifestDir) || ".";
      if (!range) {
        errors.push(`${name} is imported by ${owner} but not declared in its package.json`);
        continue;
      }
      ranges.add(range);
      const version = installedVersion(name, importer);
      versions.set(version, new Set([...(versions.get(version) ?? []), owner]));
    }
    if (versions.size > 1) {
      const detail = [...versions]
        .map(([version, owners]) => `${version} (${[...owners].sort().join(", ")})`)
        .join("; ");
      errors.push(`${name} resolves to different versions: ${detail}`);
      continue;
    }
    if (versions.size === 0) {
      continue;
    }
    const [installed] = [...versions.keys()];
    const peer = (PEER_PACKAGES as readonly string[]).includes(name);
    // The client project pins the peer version, so the range is taken for them rather than the pin from
    // the monorepo `resolutions`.
    const resolution = peer ? undefined : resolutions[name];
    const candidates = [
      ...(resolution && semver.validRange(resolution) ? [resolution] : []),
      ...[...ranges].filter((range) => semver.validRange(range) && range !== "*"),
    ].filter((range) => semver.satisfies(installed!, range));
    const range =
      candidates.sort((left, right) =>
        semver.compare(semver.minVersion(right)!, semver.minVersion(left)!),
      )[0] ?? `^${installed}`;
    if (peer) {
      peerDependencies[name] = range;
    } else {
      dependencies[name] = range;
    }
  }
  if (errors.length > 0) {
    throw new Error(
      `Dependencies of zaytra are inconsistent:\n  - ${[...new Set(errors)].join("\n  - ")}`,
    );
  }
  // Keep the gateway plugins on the tested Fusion Runtime 2 family. Newer plugin
  // patches pull in Fusion Runtime 3.0.18 and unpublished workspace: references.
  if (dependencies["@graphql-hive/gateway"]) {
    for (const plugin of [
      "@graphql-hive/plugin-aws-sigv4",
      "@graphql-hive/plugin-opentelemetry",
      "@graphql-mesh/plugin-prometheus",
    ]) {
      dependencies[plugin] = installedVersion(plugin, join(rootDir, "package.json"));
    }
  }
  return { dependencies, peerDependencies };
}

/**
 * Adds the admin shell runtime dependencies to the backend dependencies. The shell is a separate Yarn project
 * with its own lockfile, so the installed versions of packages shared with the backend may differ
 * by a patch or minor version: it is enough for the version installed in `admin/` to fall within the range
 * that the `zaytra` package already declares. Each shell package is declared in `dependencies`
 * `admin/package.json`.
 */
export function mergeShellDependencies(
  adminDir: string,
  backend: PackageDependencies,
  packages: readonly string[],
): PackageDependencies {
  const manifest = readManifest(adminDir);
  const dependencies = { ...backend.dependencies };
  const peerDependencies = { ...backend.peerDependencies };
  const errors: string[] = [];
  for (const name of packages) {
    const range = manifest.dependencies?.[name];
    if (!range) {
      errors.push(
        `${name} is loaded by the admin shell but not declared in admin/package.json dependencies`,
      );
      continue;
    }
    const installed = installedVersion(name, join(adminDir, "package.json"));
    const declared = dependencies[name] ?? peerDependencies[name];
    if (declared) {
      if (!semver.satisfies(installed, declared)) {
        errors.push(
          `${name}@${installed} of the admin shell does not satisfy zaytra range ${declared}`,
        );
      }
      continue;
    }
    if ((PEER_PACKAGES as readonly string[]).includes(name)) {
      peerDependencies[name] = range;
    } else {
      dependencies[name] = range;
    }
  }
  if (errors.length > 0) {
    throw new Error(`Admin shell dependencies are inconsistent:\n  - ${errors.join("\n  - ")}`);
  }
  const sorted = (record: Record<string, string>) =>
    Object.fromEntries(Object.entries(record).sort(([left], [right]) => left.localeCompare(right)));
  return { dependencies: sorted(dependencies), peerDependencies: sorted(peerDependencies) };
}

/**
 * The `zaytra` bin delegates to `@zaytra/cli`, so the package depends on the CLI of its own version
 * (the two are released together, `scripts/release.ts`). The bin resolves the CLI at runtime, so
 * the bundle has no import that `collectDependencies` would see.
 */
export function withCliDependency(
  computed: PackageDependencies,
  version: string,
): PackageDependencies {
  const dependencies = { ...computed.dependencies, [CLI_PACKAGE]: version };
  return {
    dependencies: Object.fromEntries(
      Object.entries(dependencies).sort(([left], [right]) => left.localeCompare(right)),
    ),
    peerDependencies: computed.peerDependencies,
  };
}
