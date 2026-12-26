import fs from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { z } from "zod";
import { resolveProjectRoot } from "@zaytra/service-config";
import { PROJECT_BUILD_DIR } from "./admin-dev.js";

/**
 * Manifest of the built platform units (`platform.json`). The `zaytra` package build writes it to
 * `dist/platform.json`, the monorepo build to `.zaytra/build/platform.json`. Bootstrap, the
 * `apps` service and the CLI find services and Apps only through it and do not scan sources. Paths in the file are
 * relative to the manifest directory.
 */
const MigrationsSchema = z
  .object({
    dir: z.string().min(1),
    schema: z.string().min(1),
    database: z.enum(["service", "workflows"]),
  })
  .strict();

const SubgraphSchema = z
  .object({
    name: z.string().min(1),
    schema: z.string().min(1),
  })
  .strict();

const PlatformUnitSchema = z
  .object({
    entry: z.string().min(1),
    assets: z.string().min(1),
    workflowClasses: z.array(z.string().min(1)).optional(),
    migrations: MigrationsSchema.optional(),
    opsSubgraph: SubgraphSchema.optional(),
    subgraph: SubgraphSchema.optional(),
  })
  .strict();

export const PlatformManifestSchema = z
  .object({
    version: z.literal(1),
    graphql: z.string().min(1),
    services: z.record(z.string(), PlatformUnitSchema),
    apps: z.record(z.string(), PlatformUnitSchema),
  })
  .strict();

export type PlatformManifest = z.infer<typeof PlatformManifestSchema>;
export type PlatformManifestUnit = z.infer<typeof PlatformUnitSchema>;

/** Manifest unit with absolute paths. */
export interface PlatformUnit {
  readonly name: string;
  readonly entry: string;
  readonly entryUrl: string;
  readonly assets: string;
  readonly migrations?: z.infer<typeof MigrationsSchema>;
  readonly opsSubgraph?: z.infer<typeof SubgraphSchema>;
  readonly subgraph?: z.infer<typeof SubgraphSchema>;
}

export interface ResolvedPlatformManifest {
  readonly path: string;
  readonly graphql: string;
  readonly services: ReadonlyMap<string, PlatformUnit>;
  readonly apps: ReadonlyMap<string, PlatformUnit>;
}

/** Variable through which the `zaytra-runtime` launcher passes the package manifest to bootstrap. */
export const PLATFORM_MANIFEST_ENV = "ZAYTRA_PLATFORM_MANIFEST";
export const PLATFORM_MANIFEST_FILE = "platform.json";

let cached: ResolvedPlatformManifest | undefined;

/**
 * `ZAYTRA_PLATFORM_MANIFEST`, otherwise by the project root: `.zaytra/build/platform.json` in the framework
 * monorepo (with `packages/zaytra` at the root), `dist/platform.json` of the installed `zaytra` package
 * in a client project.
 */
export function platformManifestPath(): string {
  const configured = process.env[PLATFORM_MANIFEST_ENV];
  if (configured) {
    return path.resolve(configured);
  }
  const root = resolveProjectRoot();
  if (fs.existsSync(path.join(root, "packages", "zaytra", "package.json"))) {
    return path.join(root, PROJECT_BUILD_DIR, PLATFORM_MANIFEST_FILE);
  }
  try {
    const packageJson = createRequire(path.join(root, "package.json")).resolve(
      "zaytra/package.json",
    );
    return path.join(path.dirname(packageJson), "dist", PLATFORM_MANIFEST_FILE);
  } catch {
    throw new Error(`Package zaytra is not installed in ${root}`);
  }
}

/** Manifest units with paths resolved from the manifest directory. */
export function resolveManifestUnits(
  entries: Record<string, PlatformManifestUnit>,
  base: string,
): ReadonlyMap<string, PlatformUnit> {
  return new Map(
    Object.entries(entries).map(([name, unit]): [string, PlatformUnit] => {
      const entry = path.resolve(base, unit.entry);
      return [
        name,
        Object.freeze({
          name,
          entry,
          entryUrl: pathToFileURL(entry).href,
          assets: path.resolve(base, unit.assets),
          ...(unit.migrations
            ? { migrations: { ...unit.migrations, dir: path.resolve(base, unit.migrations.dir) } }
            : {}),
          ...(unit.opsSubgraph
            ? {
                opsSubgraph: {
                  ...unit.opsSubgraph,
                  schema: path.resolve(base, unit.opsSubgraph.schema),
                },
              }
            : {}),
          ...(unit.subgraph
            ? { subgraph: { ...unit.subgraph, schema: path.resolve(base, unit.subgraph.schema) } }
            : {}),
        }),
      ];
    }),
  );
}

export function loadPlatformManifest(): ResolvedPlatformManifest {
  if (cached) {
    return cached;
  }
  const manifestPath = platformManifestPath();
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Platform manifest not found: ${manifestPath}; build the platform first`);
  }
  const parsed = PlatformManifestSchema.parse(JSON.parse(fs.readFileSync(manifestPath, "utf8")));
  const base = path.dirname(manifestPath);
  cached = Object.freeze({
    path: manifestPath,
    graphql: path.resolve(base, parsed.graphql),
    services: resolveManifestUnits(parsed.services, base),
    apps: resolveManifestUnits(parsed.apps, base),
  });
  return cached;
}

export function clearPlatformManifestCache(): void {
  cached = undefined;
}
