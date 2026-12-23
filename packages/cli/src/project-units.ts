import { existsSync, readFileSync, readdirSync } from "node:fs";
import { basename, join } from "node:path";
import { getProject, importSourceModule, type Project } from "./project.js";
import { APP_MANIFEST_FILE, SERVICE_ENTRY } from "./unit-conventions.js";

export type ProjectUnitKind = "service" | "app";

export interface ProjectUnit {
  readonly kind: ProjectUnitKind;
  readonly name: string;
  readonly path: string;
}

/** Unit marker by the fixed structure: `src/runtime.ts` for a service, the manifest for an App. */
const UNIT_MARKERS: Record<ProjectUnitKind, { directory: string; marker: string }> = {
  service: { directory: "services", marker: SERVICE_ENTRY },
  app: { directory: "apps", marker: APP_MANIFEST_FILE },
};

function discoverIn(root: string, kind: ProjectUnitKind): ProjectUnit[] {
  const { directory, marker } = UNIT_MARKERS[kind];
  const parent = join(root, directory);
  if (!existsSync(parent)) {
    return [];
  }
  return readdirSync(parent, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        (existsSync(join(parent, entry.name, marker)) ||
          (kind === "service" &&
            entry.name !== "bootstrap" &&
            existsSync(join(parent, entry.name, "src")))),
    )
    .map((entry) => ({ kind, name: entry.name, path: join(parent, entry.name) }));
}

/**
 * Platform unit names from the installed `zaytra`. A client unit with such a name would give
 * bootstrap two modules under one name, so the CLI rejects it before the build.
 */
function assertNoPlatformConflicts(units: readonly ProjectUnit[], project: Project): void {
  const manifest = JSON.parse(readFileSync(project.platformManifest, "utf8")) as {
    services: Record<string, unknown>;
    apps: Record<string, unknown>;
  };
  const conflicts = units.filter((unit) =>
    Object.hasOwn(unit.kind === "app" ? manifest.apps : manifest.services, unit.name),
  );
  if (conflicts.length > 0) {
    throw new Error(
      `Project units reuse platform names: ${conflicts
        .map((unit) => `${unit.kind === "app" ? "apps" : "services"}/${unit.name}`)
        .join(", ")}; rename them`,
    );
  }
}

export function discoverUnitsInRoot(root: string): ProjectUnit[] {
  return [...discoverIn(root, "app"), ...discoverIn(root, "service")].sort((left, right) => {
    if (left.kind !== right.kind) {
      return left.kind === "app" ? -1 : 1;
    }
    return left.name.localeCompare(right.name);
  });
}

/**
 * Project services (`services/<name>/src/runtime.ts`) and Apps (`apps/<code>/app.manifest.ts`). In
 * the framework monorepo this is the platform, on the client side its own units, whose names must not
 * match the platform ones.
 */
export function discoverProjectUnits(project = getProject()): ProjectUnit[] {
  const units = discoverUnitsInRoot(project.root);
  if (!project.framework) {
    assertNoPlatformConflicts(units, project);
  }
  return units;
}

export function findProjectUnit(name: string, kind?: ProjectUnitKind): ProjectUnit | undefined {
  return discoverProjectUnits().find((unit) => unit.name === name && (!kind || unit.kind === kind));
}

/**
 * The App code is the name of its directory: the subgraph route and the manifest key are built from it, and the Apps runtime
 * registers the App by the code from the manifest.
 */
export async function assertAppManifestCode(unit: ProjectUnit): Promise<void> {
  const module = await importSourceModule<Record<string, unknown>>(
    join(unit.path, APP_MANIFEST_FILE),
  );
  const codes = Object.values(module)
    .map((value) => (value as { code?: unknown } | null)?.code)
    .filter((code): code is string => typeof code === "string");
  const directory = basename(unit.path);
  if (codes.length !== 1 || codes[0] !== directory) {
    throw new Error(
      `apps/${directory}/${APP_MANIFEST_FILE} must export one manifest with code "${directory}", found ${JSON.stringify(codes)}`,
    );
  }
}
