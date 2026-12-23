/**
 * Project supergraph: SDL of platform and client subgraphs and their endpoints from the configuration.
 *
 * A unit has a subgraph if it has the `src/api/graphql-admin/schema/` directory. Platform subgraphs in
 * a client project are taken from the manifest of the installed `zaytra` (the SDL lives in its `dist/`), in
 * the framework monorepo from sources. The shared SDL is attached to the SDL of each subgraph. The supergraph
 * composition and the URLs in `join__graph` are set by the configuration (`--config`, `zaytra.yml` by default):
 * the subgraph of a service that is disabled or not assigned to an API runtime does not end up in the supergraph.
 */

import { buildSubgraphSchema, printSubgraphSchema } from "@apollo/subgraph";
import { Logger } from "@graphql-hive/logger";
import { getComposedSchemaFromConfig, loadGraphQLHTTPSubgraph } from "@graphql-mesh/compose-cli";
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { glob } from "glob";
import { adminRootFields, loadSubgraphFiles } from "@zaytra/graphql-admin-foundation";
import { join, relative, resolve } from "node:path";
import { parseConfigYaml, resolveIamHttpPort } from "@zaytra/service-config";
import { subgraphName } from "../federation-names.js";
import { getProject, supergraphPath, type Project } from "../project.js";
import { assertAppManifestCode, discoverProjectUnits, type ProjectUnit } from "../project-units.js";
import { ADMIN_SCHEMA_DIR, adminSchemaSources, hasAdminSubgraph } from "../unit-conventions.js";

/**
 * The framework monorepo supergraph from `zaytra.yml` is stored in git: admin shell types are generated
 * from it, and CI checks it against the sources.
 */
const FRAMEWORK_SUPERGRAPH = "infra/federation/supergraph-admin.graphql";
const DEFAULT_CONFIG_FILE = "zaytra.yml";

interface SubgraphSource {
  readonly name: string;
  readonly unit: Pick<ProjectUnit, "kind" | "name">;
  readonly schemaFiles: () => Promise<string[]>;
  /** Check of a client or source unit before export. */
  readonly verify?: () => Promise<void>;
}

interface ServiceConfig {
  enabled?: boolean;
  ports?: {
    ops_graphql?: number;
    admin_graphql?: number;
    app_admin_graphql?: number;
    iam_http?: number;
  };
  applications?: Record<string, { enabled?: boolean } | undefined>;
}

interface ComposeConfig {
  runtimes?: Record<string, { services: string[]; roles: string[]; broker?: { base_url: string } }>;
  services?: Record<string, ServiceConfig | undefined>;
}

async function graphqlFiles(directory: string): Promise<string[]> {
  return (await glob(join(directory, "**/*.graphql"), { nodir: true, absolute: true })).sort();
}

function sourceUnitSubgraph(unit: ProjectUnit, project: Project): SubgraphSource {
  return {
    name: subgraphName(unit, "admin"),
    unit,
    schemaFiles: async () => {
      const { shared, external } = adminSchemaSources(unit, project);
      return [...shared, ...external, ...(await graphqlFiles(join(unit.path, ADMIN_SCHEMA_DIR)))];
    },
    ...(unit.kind === "app" ? { verify: () => assertAppManifestCode(unit) } : {}),
  };
}

/** Platform subgraph from the package manifest: SDL in the assets together with a copy of the shared SDL. */
function packagedSubgraphs(project: Project): SubgraphSource[] {
  const manifest = JSON.parse(readFileSync(project.platformManifest, "utf8")) as {
    services: Record<string, { subgraph?: { name: string; schema: string } }>;
    apps: Record<string, { subgraph?: { name: string; schema: string } }>;
  };
  const base = resolve(project.platformManifest, "..");
  return (["service", "app"] as const).flatMap((kind) =>
    Object.entries(kind === "app" ? manifest.apps : manifest.services).flatMap(
      ([name, unit]): SubgraphSource[] =>
        unit.subgraph
          ? [
              {
                name: unit.subgraph.name,
                unit: { kind, name },
                schemaFiles: () => graphqlFiles(join(base, unit.subgraph!.schema)),
              },
            ]
          : [],
    ),
  );
}

/** All project subgraphs: the platform, then client units. */
export function discoverSubgraphs(project: Project = getProject()): SubgraphSource[] {
  const sourceUnits = discoverProjectUnits(project)
    .filter((unit) => hasAdminSubgraph(unit.path))
    .map((unit) => sourceUnitSubgraph(unit, project));
  return [...(project.framework ? [] : packagedSubgraphs(project)), ...sourceUnits].sort(
    (left, right) => left.name.localeCompare(right.name),
  );
}

function loadComposeConfig(project: Project, configFile: string): ComposeConfig {
  const path = resolve(project.root, configFile);
  if (!existsSync(path)) {
    throw new Error(`Configuration not found: ${path}`);
  }
  // The runtime configuration inherits roles and application settings via YAML merge (<<).
  return parseConfigYaml(readFileSync(path, "utf8")) as ComposeConfig;
}

/** Broker URL of the single API runtime the service is assigned to. */
function apiBaseUrl(config: ComposeConfig, service: string): string {
  const owners = Object.values(config.runtimes ?? {}).filter(
    (runtime) => runtime.roles.includes("api") && runtime.services.includes(service),
  );
  if (owners.length !== 1 || !owners[0]!.broker) {
    throw new Error(`Invalid API placement for ${service}`);
  }
  return owners[0]!.broker.base_url;
}

/** Subgraph endpoint from the configuration, or `undefined` if the unit is disabled or has no port. */
function subgraphEndpoint(config: ComposeConfig, unit: SubgraphSource["unit"]): string | undefined {
  const apps = config.services?.apps;
  const service = unit.kind === "app" ? apps : config.services?.[unit.name];
  const enabled =
    unit.kind === "app"
      ? apps?.enabled !== false && apps?.applications?.[unit.name]?.enabled !== false
      : service?.enabled !== false;
  let port = service?.ports?.admin_graphql ?? service?.ports?.iam_http;
  if (unit.kind === "app") {
    port = apps?.ports?.app_admin_graphql;
  } else if (unit.name === "iam") {
    port = resolveIamHttpPort(service?.ports);
  }
  if (!enabled || !port || (unit.kind === "app" && !apps?.applications?.[unit.name])) {
    return undefined;
  }
  const endpoint = new URL(apiBaseUrl(config, unit.kind === "app" ? "apps" : unit.name));
  endpoint.port = String(port);
  endpoint.pathname = unit.kind === "app" ? `/subgraphs/${unit.name}/graphql` : "/graphql";
  endpoint.search = "";
  endpoint.hash = "";
  return endpoint.toString();
}

async function exportSubgraph(source: SubgraphSource, outputPath: string) {
  try {
    await source.verify?.();
    const files = await source.schemaFiles();
    const documents = loadSubgraphFiles(files);
    const schema = buildSubgraphSchema(documents);
    writeFileSync(outputPath, printSubgraphSchema(schema), "utf-8");
    console.log(`✅ ${source.name} (${files.length} files)`);
    return documents;
  } catch (error: any) {
    console.error(`❌ ${source.name}: ${error.message}`);
    return null;
  }
}

/** Mesh Compose logger to the CLI console: warnings and errors only. */
const composeLogger = new Logger({ level: "warn" });

interface SchemaBuildOptions {
  config?: string;
}

/**
 * Exports subgraph SDL to `.zaytra/build/schema/` and composes the supergraph into
 * `.zaytra/build/supergraph-admin.graphql`. In the framework monorepo the supergraph from `zaytra.yml`
 * is also written to `infra/federation/`, where it is stored in git.
 */
export async function buildSchemas(options: SchemaBuildOptions = {}): Promise<void> {
  const project = getProject();
  const configFile = options.config ?? process.env.CONFIG_FILE ?? DEFAULT_CONFIG_FILE;
  const config = loadComposeConfig(project, configFile);
  const schemaDir = join(project.buildDir, "schema");
  rmSync(schemaDir, { recursive: true, force: true });
  mkdirSync(schemaDir, { recursive: true });

  console.log("📋 Exporting subgraph schemas\n");
  const included: { name: string; endpoint: string; file: string }[] = [];
  const declarations: ReturnType<typeof loadSubgraphFiles> = [];
  let failed = 0;
  for (const source of discoverSubgraphs(project)) {
    const file = join(schemaDir, `${source.name}.graphql`);
    const documents = await exportSubgraph(source, file);
    if (!documents) {
      failed++;
      continue;
    }
    const endpoint = subgraphEndpoint(config, source.unit);
    if (endpoint) {
      declarations.push(...documents);
      included.push({ name: source.name, endpoint, file });
    } else {
      console.log(`   ${source.name}: not enabled in ${configFile}, left out of the supergraph`);
    }
  }
  if (failed > 0) {
    console.error(`\n❌ ${failed} subgraph(s) failed to export`);
    process.exitCode = 1;
    return;
  }

  // Each public field has one owner across enabled subgraphs. Check the original SDL
  // so Apollo-generated _entities and _service fields do not count as duplicates.
  const tenantRoots = adminRootFields(declarations);

  console.log(`\n🔗 Composing supergraph from ${included.length} subgraph(s)...`);
  const supergraph = await getComposedSchemaFromConfig(
    {
      cwd: project.root,
      subgraphs: included.map((subgraph) => ({
        sourceHandler: loadGraphQLHTTPSubgraph(subgraph.name, {
          endpoint: subgraph.endpoint,
          source: subgraph.file,
        }),
      })),
    },
    composeLogger,
  );
  await buildOpsSchemas(project, config, tenantRoots);
  const output = supergraphPath(project);
  writeFileSync(output, supergraph, "utf-8");
  console.log(`✅ ${relative(project.root, output)}`);
  if (project.framework && configFile === DEFAULT_CONFIG_FILE) {
    copyFileSync(output, join(project.root, FRAMEWORK_SUPERGRAPH));
    console.log(`✅ ${FRAMEWORK_SUPERGRAPH}`);
  }
}

/** The Ops surface never inherits Admin shared types, App subgraphs or tenant routing. */
export function discoverOpsSubgraphs(project: Project = getProject()): SubgraphSource[] {
  const sources: SubgraphSource[] = [];
  if (!project.framework) {
    const manifest = JSON.parse(readFileSync(project.platformManifest, "utf8")) as {
      services: Record<string, { opsSubgraph?: { name: string; schema: string } }>;
    };
    for (const [name, { opsSubgraph }] of Object.entries(manifest.services)) {
      if (opsSubgraph) {
        sources.push({
          name: opsSubgraph.name,
          unit: { kind: "service", name },
          schemaFiles: () =>
            graphqlFiles(resolve(project.platformManifest, "..", opsSubgraph.schema)),
        });
      }
    }
  }
  for (const unit of discoverProjectUnits(project)) {
    const dir = join(unit.path, "src/api/graphql-ops/schema");
    if (unit.kind === "service" && existsSync(dir)) {
      sources.push({ unit, name: unit.name + "-ops", schemaFiles: () => graphqlFiles(dir) });
    }
  }
  return sources.sort((a, b) => a.name.localeCompare(b.name));
}

async function buildOpsSchemas(
  project: Project,
  config: ComposeConfig,
  tenant: ReturnType<typeof adminRootFields>,
) {
  const dir = join(project.buildDir, "schema-ops");
  rmSync(dir, { recursive: true, force: true });
  rmSync(join(project.buildDir, "supergraph-ops.graphql"), { force: true });
  rmSync(join(project.buildDir, "ops-routes.json"), { force: true });
  mkdirSync(dir, { recursive: true });
  const routes: Record<string, { service: string; endpoint: string }> = Object.create(null);
  const subgraphs = [];
  for (const source of discoverOpsSubgraphs(project)) {
    const service = source.unit.name;
    const owner = config.services?.[service];
    if (!owner || owner.enabled === false) {
      continue;
    }
    const port = service === "iam" ? resolveIamHttpPort(owner.ports) : owner.ports?.ops_graphql;
    if (!port) {
      throw new Error("Missing Ops port for " + service);
    }
    const url = new URL(apiBaseUrl(config, service));
    url.port = String(port);
    url.pathname = "/internal/ops/graphql";
    url.search = url.hash = "";
    const endpoint = url.href;
    const file = join(dir, source.name + ".graphql");
    const docs = await exportSubgraph(source, file);
    if (!docs) {
      throw new Error("Cannot export Ops subgraph " + service);
    }
    const roots = adminRootFields(docs);
    for (const root of ["Query", "Mutation"] as const) {
      for (const field of roots[root]) {
        const key = root + "." + field;
        if (routes[key] || tenant[root].has(field)) {
          throw new Error("Ambiguous Ops operation " + key);
        }
        routes[key] = { service, endpoint };
      }
    }
    subgraphs.push({
      sourceHandler: loadGraphQLHTTPSubgraph(source.name, { endpoint, source: file }),
    });
  }
  if (subgraphs.length) {
    const schema = await getComposedSchemaFromConfig(
      { cwd: project.root, subgraphs },
      composeLogger,
    );
    writeFileSync(join(project.buildDir, "supergraph-ops.graphql"), schema);
  }
  writeFileSync(join(project.buildDir, "ops-routes.json"), JSON.stringify(routes, null, 2) + "\n");
}
