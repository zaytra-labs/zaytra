/**
 * DB migrations (node-pg-migrate) from unit manifests: first the platform (`platform.json`
 * of the installed `zaytra` or of the built monorepo), then client services and Apps
 * (`.zaytra/build/project.json`). The CLI does not scan sources: the migrations directory, the journal schema and the DB
 * are recorded in the manifest at build time.
 *
 * Before units, the platform `cache` schema (tag versions and the journal
 * of their changes, ADR-022) is created in each business data database: it has no owner service, and a transaction of any unit may write tags.
 *
 * Conventions: unit migrations live in `migrations/domains/<NNNN_name>/*.sql`, the journal schema is the
 * service name (`-` → `_`) or `app_<code>` for an App, the table is `pgmigrations`. Connections are taken from
 * the project configuration, environment variables from the process and `.env` at the project root.
 */

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join } from "node:path";
import { parseEnv } from "node:util";
import { CACHE_SCHEMA_SQL } from "@zaytra/cache/schema";
import { parseConfigYaml } from "@zaytra/service-config";
import {
  PlatformManifestSchema,
  ProjectManifestSchema,
  resolveManifestUnits,
  type PlatformUnit,
} from "@zaytra/service-config/platform";
import { writeUnitsManifest } from "../platform-manifest.js";
import { getProject, type Project } from "../project.js";
import { discoverProjectUnits, type ProjectUnit, type ProjectUnitKind } from "../project-units.js";
import { MIGRATIONS_DIR } from "../unit-conventions.js";
import { buildUnits } from "./build-services.js";

interface MigratableUnit {
  name: string;
  kind: ProjectUnitKind;
  origin: "platform" | "project";
  dir: string;
  databaseRef: "service" | "workflows";
  migrationsSchema: string;
}

interface DatabaseConfig {
  host: string;
  port: number;
  user: string;
  password: string;
  database: string;
  schema?: string | null;
  sslmode?: string;
  channel_binding?: string;
}

interface ServiceConfig {
  db?: DatabaseConfig;
  database?: DatabaseConfig;
  [key: string]: unknown;
}

interface ConfigStructure {
  shared?: {
    db?: { default: DatabaseConfig };
    database?: { default: DatabaseConfig };
  };
  services?: Record<string, ServiceConfig>;
  workflows?: {
    dbos_database_url?: string;
  };
}

let localEnvironment: Record<string, string | undefined> | undefined;

/** `.env` at the project root; process variables take precedence. */
function projectEnvironment(project: Project): Record<string, string | undefined> {
  if (!localEnvironment) {
    const envPath = join(project.root, ".env");
    localEnvironment = existsSync(envPath) ? parseEnv(readFileSync(envPath, "utf8")) : {};
  }
  return localEnvironment;
}

function resolveEnvironmentVariable(project: Project, name: string): string | undefined {
  return process.env[name] ?? projectEnvironment(project)[name];
}

function substituteEnvironmentVariables(project: Project, value: string): string {
  return value.replace(/\$\{([A-Z][A-Z0-9_]*)\}/g, (placeholder, name: string) => {
    return resolveEnvironmentVariable(project, name) ?? placeholder;
  });
}

function buildDatabaseUrl(project: Project, config: DatabaseConfig): string {
  const substitute = (value: string) => substituteEnvironmentVariables(project, value);
  const url = new URL("postgresql://localhost");
  url.username = substitute(config.user);
  url.password = substitute(config.password);
  url.hostname = substitute(config.host);
  url.port = String(config.port);
  url.pathname = `/${substitute(config.database)}`;
  if (config.sslmode) {
    url.searchParams.set("sslmode", substitute(config.sslmode));
  }
  if (config.channel_binding) {
    url.searchParams.set("channel_binding", substitute(config.channel_binding));
  }
  return url.toString();
}

function loadConfig(project: Project): ConfigStructure {
  const configFile = process.env.CONFIG_FILE || "zaytra.yml";
  const configPath = join(project.root, configFile);
  if (!existsSync(configPath)) {
    return {};
  }
  return parseConfigYaml(readFileSync(configPath, "utf-8")) as ConfigStructure;
}

/**
 * The service DB from its configuration, the shared DB or `DATABASE_URL`; Apps migrate into the DB of the service
 * `apps`.
 */
function serviceDatabaseUrl(project: Project, config: ConfigStructure, service: string) {
  const serviceConfig = config.services?.[service];
  const database =
    serviceConfig?.db ??
    serviceConfig?.database ??
    config.shared?.db?.default ??
    config.shared?.database?.default;
  return database ? buildDatabaseUrl(project, database) : (process.env.DATABASE_URL ?? null);
}

function workflowSystemDatabaseUrl(project: Project, config: ConfigStructure): string | null {
  const configured = config.workflows?.dbos_database_url;
  if (!configured) {
    return process.env.DBOS_DATABASE_URL ?? null;
  }
  const reference = /^\$\{([A-Z][A-Z0-9_]*)\}$/.exec(configured);
  return reference ? (resolveEnvironmentVariable(project, reference[1]!) ?? null) : configured;
}

function migrationDatabaseUrl(project: Project, config: ConfigStructure, unit: MigratableUnit) {
  return unit.databaseRef === "workflows"
    ? workflowSystemDatabaseUrl(project, config)
    : serviceDatabaseUrl(project, config, unit.kind === "app" ? "apps" : unit.name);
}

function migratable(
  units: ReadonlyMap<string, PlatformUnit>,
  kind: ProjectUnitKind,
  origin: MigratableUnit["origin"],
): MigratableUnit[] {
  return [...units.values()]
    .flatMap((unit) =>
      unit.migrations
        ? [
            {
              name: unit.name,
              kind,
              origin,
              dir: unit.migrations.dir,
              databaseRef: unit.migrations.database,
              migrationsSchema: unit.migrations.schema,
            },
          ]
        : [],
    )
    .sort((left, right) => left.name.localeCompare(right.name));
}

function readManifest<T>(path: string, parse: (value: unknown) => T): T {
  if (!existsSync(path)) {
    throw new Error(`Units manifest not found: ${path}; run zaytra build first`);
  }
  return parse(JSON.parse(readFileSync(path, "utf8")));
}

function newestMigrationTime(directory: string): number {
  if (!existsSync(directory)) {
    return 0;
  }
  return Math.max(
    0,
    ...readdirSync(directory, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry) => statSync(join(entry.parentPath, entry.name)).mtimeMs),
  );
}

/**
 * `project.json` is stale for migrations: it is missing, a discovered unit is missing from it, or SQL in the unit's
 * sources is newer than the manifest (migrations are taken from the copy in `.zaytra/build`).
 */
function staleProjectManifest(project: Project, units: readonly ProjectUnit[]): boolean {
  if (!existsSync(project.projectManifest)) {
    return true;
  }
  const manifest = ProjectManifestSchema.parse(
    JSON.parse(readFileSync(project.projectManifest, "utf8")),
  );
  const builtAt = statSync(project.projectManifest).mtimeMs;
  return units.some(
    (unit) =>
      !Object.hasOwn(unit.kind === "app" ? manifest.apps : manifest.services, unit.name) ||
      newestMigrationTime(join(unit.path, MIGRATIONS_DIR)) > builtAt,
  );
}

/**
 * Client units from `project.json`. If the manifest is stale (the project has not been built yet, a
 * unit or a new migration appeared), the CLI first builds the units without checks (`zaytra db migrate` runs right
 * after `zaytra create`).
 */
async function projectUnits(project: Project): Promise<MigratableUnit[]> {
  if (project.framework) {
    return [];
  }
  const units = discoverProjectUnits(project);
  if (units.length === 0) {
    return [];
  }
  if (staleProjectManifest(project, units)) {
    console.log("📦 Building project units for migrations...");
    const results = await buildUnits(units, true, { quiet: true, detectCircularImports: false });
    const failed = results.filter((result) => !result.success);
    if (failed.length > 0) {
      throw new Error(`Build failed: ${failed.map((result) => result.name).join(", ")}`);
    }
    await writeUnitsManifest(project);
  }
  const manifest = readManifest(project.projectManifest, (value) =>
    ProjectManifestSchema.parse(value),
  );
  const base = dirname(project.projectManifest);
  return [
    ...migratable(resolveManifestUnits(manifest.services, base), "service", "project"),
    ...migratable(resolveManifestUnits(manifest.apps, base), "app", "project"),
  ];
}

/** The platform, then the project; within each, services, then Apps. */
async function migratableUnits(project: Project): Promise<MigratableUnit[]> {
  const platform = readManifest(project.platformManifest, (value) =>
    PlatformManifestSchema.parse(value),
  );
  const base = dirname(project.platformManifest);
  return [
    ...migratable(resolveManifestUnits(platform.services, base), "service", "platform"),
    ...migratable(resolveManifestUnits(platform.apps, base), "app", "platform"),
    ...(await projectUnits(project)),
  ];
}

/** Platform migrations use built-in `uuidv7()`, which first appeared in PostgreSQL 18. */
export const MIN_POSTGRES_VERSION_NUM = 180000;

/** An error for a server older than PostgreSQL 18 (`server_version_num`), otherwise undefined. */
export function postgresVersionError(serverVersionNum: number): string | undefined {
  if (serverVersionNum >= MIN_POSTGRES_VERSION_NUM) {
    return undefined;
  }
  const major = Math.floor(serverVersionNum / 10000);
  return `PostgreSQL 18 or newer is required (migrations use uuidv7()); the server runs PostgreSQL ${major}`;
}

type CacheSchemaResult = "done" | "failed" | "unsupported";

/**
 * The `cache` schema in the business data database: the `CACHE_SCHEMA_SQL` statements are idempotent and run on
 * every start, before unit migrations. A server older than PostgreSQL 18 is `unsupported`.
 */
async function migrateCacheSchema(databaseUrl: string): Promise<CacheSchemaResult> {
  console.log("📦 Migrating platform cache schema...");
  console.log(`   Database: ${databaseUrl.replace(/:[^:@]+@/, ":***@")}`);
  const { default: pg } = await import("pg");
  const client = new pg.Client({ connectionString: databaseUrl });
  try {
    await client.connect();
    const { rows } = await client.query<{ server_version_num: string }>("SHOW server_version_num");
    const versionError = postgresVersionError(Number(rows[0]?.server_version_num));
    if (versionError) {
      console.error(`   ❌ ${versionError}`);
      return "unsupported";
    }
    await client.query(CACHE_SCHEMA_SQL);
    console.log(`   ✅ Done`);
    return "done";
  } catch (error: any) {
    console.error(`   ❌ cache: ${error.message}`);
    return "failed";
  } finally {
    await client.end().catch(() => {});
  }
}

async function runNodePgMigrateMigration(databaseUrl: string, unit: MigratableUnit) {
  const { runner } = await import("node-pg-migrate");
  await runner({
    databaseUrl,
    dir: `${unit.dir}/domains/**/*.sql`,
    useGlob: true,
    direction: "up",
    migrationsTable: "pgmigrations",
    migrationsSchema: unit.migrationsSchema,
    createMigrationsSchema: true,
    singleTransaction: false,
    checkOrder: true,
    log: () => {},
  });
}

async function migrateUnit(
  project: Project,
  config: ConfigStructure,
  unit: MigratableUnit,
): Promise<boolean> {
  console.log(`📦 Migrating ${unit.kind} ${unit.name} (${unit.origin})...`);
  const databaseUrl = migrationDatabaseUrl(project, config, unit);
  if (!databaseUrl) {
    console.error(`   ❌ Database reference "${unit.databaseRef}" is not configured`);
    return false;
  }
  console.log(`   Database: ${databaseUrl.replace(/:[^:@]+@/, ":***@")}`);
  try {
    await runNodePgMigrateMigration(databaseUrl, unit);
    console.log(`   ✅ Done`);
    return true;
  } catch (error: any) {
    console.error(`   ❌ ${unit.name}: ${error.message}`);
    return false;
  }
}

/** Migrations of all units or of one (`--service`/`--app`). */
export async function runMigrations(target?: {
  kind: ProjectUnitKind;
  name: string;
}): Promise<boolean> {
  const project = getProject();
  const config = loadConfig(project);
  const units = await migratableUnits(project);
  const selected = target
    ? units.filter((unit) => unit.kind === target.kind && unit.name === target.name)
    : units;

  if (target && selected.length === 0) {
    const available = units.filter((unit) => unit.kind === target.kind).map((unit) => unit.name);
    console.error(`❌ Unknown ${target.kind} with migrations: ${target.name}`);
    console.log(`   Available: ${available.join(", ")}`);
    return false;
  }

  console.log(`📋 Running migrations for ${selected.length} unit(s)\n`);
  let failed = 0;
  const businessDatabases = new Set(
    selected
      .filter((unit) => unit.databaseRef === "service")
      .map((unit) => migrationDatabaseUrl(project, config, unit))
      .filter((url): url is string => url !== null),
  );
  let cacheFailed = 0;
  for (const databaseUrl of businessDatabases) {
    const result = await migrateCacheSchema(databaseUrl);
    if (result === "unsupported") {
      return false;
    }
    if (result === "failed") {
      cacheFailed++;
    }
  }
  for (const unit of selected) {
    if (!(await migrateUnit(project, config, unit))) {
      failed++;
    }
  }

  console.log(`\n${"═".repeat(50)}\n`);
  if (cacheFailed > 0) {
    console.log(`⚠️  Platform cache schema failed in ${cacheFailed} database(s)`);
    return false;
  }
  if (failed === 0) {
    console.log(`✅ All ${selected.length} unit(s) migrated successfully`);
    return true;
  }
  console.log(`⚠️  ${selected.length - failed} succeeded, ${failed} failed`);
  return false;
}
