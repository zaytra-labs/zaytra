import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { resolveProjectRoot } from "@zaytra/service-config";
import { PROJECT_BUILD_DIR } from "./admin-dev.js";
import {
  loadPlatformManifest,
  PlatformManifestSchema,
  resolveManifestUnits,
  type PlatformUnit,
} from "./platform-manifest.js";

/**
 * Manifest of client units (`.zaytra/build/project.json`). It is written by `zaytra build` of the client
 * project in the `platform.json` format, only without the shared SDL: the shared SDL is supplied by the `zaytra` package.
 */
export const ProjectManifestSchema = PlatformManifestSchema.omit({ graphql: true });
export type ProjectManifest = z.infer<typeof ProjectManifestSchema>;
export const PROJECT_MANIFEST_FILE = "project.json";

/** Where the unit comes from: the built platform or the client project directories. */
export type UnitOrigin = "platform" | "project";

export interface RegisteredUnit extends PlatformUnit {
  readonly origin: UnitOrigin;
  /** Manifest in which the unit is declared. */
  readonly manifest: string;
}

/**
 * Runtime registry of services and Apps: the platform table and client units. For bootstrap and the
 * `apps` service a platform unit and a client unit are indistinguishable; only the source manifest differs.
 */
export interface UnitRegistry {
  readonly services: ReadonlyMap<string, RegisteredUnit>;
  readonly apps: ReadonlyMap<string, RegisteredUnit>;
  /** Manifests read: the platform and, if the project is built, `project.json`. */
  readonly manifests: readonly string[];
}

let cached: UnitRegistry | undefined;

/** `.zaytra/build/project.json` at the project root. */
export function projectManifestPath(): string {
  return path.join(resolveProjectRoot(), PROJECT_BUILD_DIR, PROJECT_MANIFEST_FILE);
}

function registered(
  units: ReadonlyMap<string, PlatformUnit>,
  origin: UnitOrigin,
  manifest: string,
): [string, RegisteredUnit][] {
  return [...units].map(([name, unit]) => [name, Object.freeze({ ...unit, origin, manifest })]);
}

/** Merges platform and project units; the same name in both sources is a startup error. */
function merge(
  kind: "Service" | "App",
  platform: [string, RegisteredUnit][],
  project: [string, RegisteredUnit][],
): ReadonlyMap<string, RegisteredUnit> {
  const units = new Map(platform);
  for (const [name, unit] of project) {
    const existing = units.get(name);
    if (existing) {
      throw new Error(
        `${kind} "${name}" is defined both by the platform (${existing.manifest}) and by the project (${unit.manifest}); rename the project ${kind.toLowerCase()}`,
      );
    }
    units.set(name, unit);
  }
  return units;
}

export function loadUnitRegistry(): UnitRegistry {
  if (cached) {
    return cached;
  }
  const platform = loadPlatformManifest();
  const projectPath = projectManifestPath();
  const project = fs.existsSync(projectPath)
    ? ProjectManifestSchema.parse(JSON.parse(fs.readFileSync(projectPath, "utf8")))
    : undefined;
  const projectBase = path.dirname(projectPath);
  const projectUnits = (entries: ProjectManifest["services"] | undefined) =>
    entries ? registered(resolveManifestUnits(entries, projectBase), "project", projectPath) : [];

  cached = Object.freeze({
    services: merge(
      "Service",
      registered(platform.services, "platform", platform.path),
      projectUnits(project?.services),
    ),
    apps: merge(
      "App",
      registered(platform.apps, "platform", platform.path),
      projectUnits(project?.apps),
    ),
    manifests: Object.freeze(project ? [platform.path, projectPath] : [platform.path]),
  });
  return cached;
}

export function clearUnitRegistryCache(): void {
  cached = undefined;
}

function notListed(kind: "Service" | "App", name: string, registry: UnitRegistry): Error {
  return new Error(`${kind} "${name}" is not listed in ${registry.manifests.join(" or ")}`);
}

/** Service from the registry; an unknown name is an error with the paths of the manifests read. */
export function getRegisteredService(name: string): RegisteredUnit {
  const registry = loadUnitRegistry();
  const unit = registry.services.get(name);
  if (!unit) {
    throw notListed("Service", name, registry);
  }
  return unit;
}

/** App from the registry; the App code is the name of its directory and also the manifest key. */
export function getRegisteredApp(code: string): RegisteredUnit {
  const registry = loadUnitRegistry();
  const unit = registry.apps.get(code);
  if (!unit) {
    throw notListed("App", code, registry);
  }
  return unit;
}

/**
 * Service assets directory (SDL, migrations). The service does not compute it from `import.meta.url`: in the shared
 * bundle of the `zaytra` package the service code lives in shared chunks, and the assets in `dist/services/<name>/`;
 * for a client service in `.zaytra/build/services/<name>/`.
 */
export function getServiceAssetsDir(name: string): string {
  return getRegisteredService(name).assets;
}
