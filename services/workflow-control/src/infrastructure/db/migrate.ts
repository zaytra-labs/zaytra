import { runner } from "node-pg-migrate";

/** Applies the domain SQL migrations of the workflow_control schema. */
export async function runMigrations(
  connectionString: string,
  migrationsFolder: string,
): Promise<void> {
  // `schema` is an application option, not a PostgreSQL connection parameter.
  const cleanUrl = connectionString.replace(/[?&]schema=[^&]+/g, "");

  await runner({
    databaseUrl: cleanUrl,
    dir: `${migrationsFolder}/domains/**/*.sql`,
    useGlob: true,
    direction: "up",
    migrationsTable: "pgmigrations",
    migrationsSchema: "workflow_control",
    createMigrationsSchema: true,
    singleTransaction: false,
    checkOrder: true,
    log: () => {},
  });
}
