import { buildDbUrl, type Config } from "@zaytra/service-config";
import {
  instrumentPgPool,
  isSqlCounterEnabled,
  observePoolErrors,
  TransactionManager,
  type Logger,
} from "@zaytra/service-runtime";
import { drizzle } from "drizzle-orm/node-postgres";
import { Pool, type PoolConfig } from "pg";

export interface ServiceDatabaseOptions {
  /** The shared business DB or a separate DBOS system DB. */
  readonly ref?: "service" | "workflows";
  readonly poolSize?: number | ((input: { config: Config }) => number);
  readonly pools?: Readonly<Record<string, { readonly max: number }>>;
  readonly transactionManager?: new (db: any) => TransactionManager<any, any>;
}

/** Owns only dedicated pools; the shared pool is closed by DatabaseModule. */
export function createServiceDatabase(input: {
  name: string;
  config: Config;
  options?: ServiceDatabaseOptions;
  models?: Record<string, unknown>;
  shared?: Pool;
  logger: Logger;
  createPool?: (config: PoolConfig) => Pool;
}) {
  const options = input.options ?? {};
  const owned: Pool[] = [];
  const pools: Record<string, Pool> = {};
  const createPool = input.createPool ?? ((config) => new Pool(config));
  const size =
    typeof options.poolSize === "function"
      ? options.poolSize({ config: input.config })
      : options.poolSize;
  const connectionString = () => {
    if (options.ref === "workflows") {
      const url = input.config.workflows?.dbos_database_url;
      if (!url) {
        throw new Error(`Service "${input.name}" requires the workflows database`);
      }
      return url;
    }
    const db = input.config.services[input.name]?.db;
    if (!db) {
      throw new Error(`Service "${input.name}" requires database configuration`);
    }
    return buildDbUrl({ ...db, schema: null });
  };
  const allocate = (name: string, max: number) => {
    if (!Number.isInteger(max) || max < 1) {
      throw new Error(`Invalid pool size for ${input.name}.${name}`);
    }
    const pool = createPool({
      connectionString: connectionString(),
      max,
      application_name: `zaytra-${input.name}-${name}`,
    });
    // An error on a checked-out connection must not terminate the process via an unhandled error.
    observePoolErrors(pool, (error: Error) =>
      input.logger.error({ error, pool: name }, "Database pool failed"),
    );
    if (isSqlCounterEnabled()) {
      instrumentPgPool(pool);
    }
    owned.push(pool);
    return pool;
  };
  try {
    for (const [name, pool] of Object.entries(options.pools ?? {})) {
      if (name === "main") {
        throw new Error('Use poolSize to configure the "main" pool');
      }
      if (!Number.isInteger(pool.max) || pool.max < 1) {
        throw new Error(`Invalid pool size for ${input.name}.${name}`);
      }
    }
    pools.main =
      options.ref === "workflows" || size !== undefined
        ? allocate("main", size ?? 10)
        : input.shared!;
    if (!pools.main) {
      throw new Error(`Service "${input.name}" requires a database pool`);
    }
    for (const [name, pool] of Object.entries(options.pools ?? {})) {
      pools[name] = allocate(name, pool.max);
    }
    const db = Object.assign(drizzle({ client: pools.main, schema: input.models ?? {} }), {
      pools,
    });
    // The default manager accepts cache tags only of its own service (`{name}:`).
    const txManager = options.transactionManager
      ? new options.transactionManager(db)
      : TransactionManager.forService<any, any>(input.name, db);
    return {
      db,
      txManager,
      close: async () => {
        const results = await Promise.allSettled(
          owned
            .splice(0)
            .reverse()
            .map((pool) => pool.end()),
        );
        const failed = results.find((result) => result.status === "rejected");
        if (failed?.status === "rejected") {
          throw failed.reason;
        }
      },
    };
  } catch (error) {
    for (const pool of owned) {
      void pool.end().catch(() => {});
    }
    throw error;
  }
}
