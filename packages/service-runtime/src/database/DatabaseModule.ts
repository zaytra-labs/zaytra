import { businessPoolOptions } from "./businessPoolOptions.js";
import {
  DynamicModule,
  Global,
  Inject,
  Injectable,
  Logger,
  Module,
  OnApplicationShutdown,
  OnModuleInit,
} from "@nestjs/common";
import { DrizzleDataSource } from "@zaytra/workflow-runtime";
import { Pool, type PoolConfig } from "pg";
import type { DbConfig } from "@zaytra/service-config";
import { buildDbUrl } from "@zaytra/service-config";
import { instrumentPgPool, isSqlCounterEnabled } from "./sqlCounter.js";
import { warmPool } from "./warmPool.js";
import { observePoolErrors } from "./observePoolErrors.js";
import { TransactionPool } from "./transactionPool.js";

export const DBOS_DATASOURCE = Symbol("DBOS_DATASOURCE");
const DBOS_DATASOURCE_POOL = Symbol("DBOS_DATASOURCE_POOL");
export const DBOS_DATASOURCE_POOL_MAX = 8;
/** Schema of the DBOS `transaction_completion` checkpoints in the business DB. */
export const DBOS_TRANSACTION_SCHEMA = "dbos";

export const DATABASE_CLIENT = Symbol("DATABASE_CLIENT");
export const DATABASE_CONNECTION_OPTIONS = Symbol("DATABASE_CONNECTION_OPTIONS");

export type DatabaseClient = Pool;

/**
 * Immutable connection settings for the shared database infrastructure.
 */
export interface DatabaseConnectionOptions {
  readonly host: string;
  readonly port: number;
  readonly username: string;
  readonly password: string;
  readonly database: string;
  readonly min: number;
  readonly max: number;
  readonly transaction_max: number;
  readonly idle_timeout: number;
  readonly connect_timeout: number;
  readonly max_lifetime: number;
}

export interface DatabaseModuleOptions {
  /** Database connection config */
  db: DbConfig;
  /** node-postgres pool options in seconds. */
  pool?: {
    /** Minimum connections of the business pool; at startup the pool is warmed up to it. */
    min?: number;
    max?: number;
    /** Size of the DBOS transactional steps pool. */
    transaction_max?: number;
    idle_timeout?: number;
    connect_timeout?: number;
    max_lifetime?: number;
  };
}

export const InjectDatabaseClient = () => Inject(DATABASE_CLIENT);
export const InjectDatabaseConnectionOptions = () => Inject(DATABASE_CONNECTION_OPTIONS);

@Injectable()
class DatabaseLifecycle implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger("DatabaseModule");

  constructor(
    @Inject(DATABASE_CLIENT)
    private readonly client: DatabaseClient,
    @Inject(DBOS_DATASOURCE_POOL)
    private readonly dataSourcePool: Pool,
    @Inject(DATABASE_CONNECTION_OPTIONS)
    private readonly connection: DatabaseConnectionOptions,
  ) {}

  async onModuleInit(): Promise<void> {
    await warmPool(this.client, this.connection.min);
  }

  async onApplicationShutdown(): Promise<void> {
    this.logger.log("Closing database connection pool...");
    // DBOS.shutdown() completed in the previous onModuleDestroy phase.
    await Promise.all([this.client.end(), this.dataSourcePool.end()]);
    this.logger.log("Database connection pool closed");
  }
}

@Global()
@Module({})
export class DatabaseModule {
  static forRoot(options: DatabaseModuleOptions): DynamicModule {
    // Build connection string from config (without schema for shared pool)
    const connectionString = buildDbUrl({ ...options.db, schema: null });
    const connectionOptions: DatabaseConnectionOptions = Object.freeze({
      host: options.db.host,
      port: options.db.port,
      username: options.db.user,
      password: options.db.password,
      database: options.db.database,
      min: options.pool?.min ?? 0,
      max: options.pool?.max ?? 10,
      transaction_max: options.pool?.transaction_max ?? DBOS_DATASOURCE_POOL_MAX,
      idle_timeout: options.pool?.idle_timeout ?? 20,
      connect_timeout: options.pool?.connect_timeout ?? 30,
      max_lifetime: options.pool?.max_lifetime ?? 60 * 30,
    });
    if (connectionOptions.min < 0 || connectionOptions.min > connectionOptions.max) {
      throw new Error("Minimum database pool size must be between zero and its maximum");
    }

    const poolConfig: PoolConfig = {
      connectionString,
      min: connectionOptions.min,
      max: connectionOptions.max,
      idleTimeoutMillis: connectionOptions.idle_timeout * 1_000,
      connectionTimeoutMillis: connectionOptions.connect_timeout * 1_000,
      maxLifetimeSeconds: connectionOptions.max_lifetime,
      application_name: "zaytra",
      ...businessPoolOptions,
    };
    const client = new Pool(poolConfig);
    const logger = new Logger("DatabaseModule");
    // Diagnostic per-operation SQL counter (ZAYTRA_SQL_COUNTER); off by default.
    const countSql = isSqlCounterEnabled();
    if (countSql) {
      instrumentPgPool(client);
      logger.warn("SQL counter is enabled: statements are counted per operation");
    }
    observePoolErrors(client, (error: Error) => {
      logger.error({ error }, "PostgreSQL application pool connection failed");
    });

    return {
      module: DatabaseModule,
      providers: [
        {
          provide: DATABASE_CLIENT,
          useValue: client,
        },
        {
          provide: DATABASE_CONNECTION_OPTIONS,
          useValue: connectionOptions,
        },
        {
          provide: DBOS_DATASOURCE_POOL,
          inject: [DATABASE_CONNECTION_OPTIONS],
          useFactory: (connection: DatabaseConnectionOptions) => {
            const pool = new TransactionPool({
              connectionString,
              max: connection.transaction_max,
              idleTimeoutMillis: connection.idle_timeout * 1_000,
              connectionTimeoutMillis: connection.connect_timeout * 1_000,
              maxLifetimeSeconds: connection.max_lifetime,
              application_name: "zaytra-transactions",
              ...businessPoolOptions,
            });
            observePoolErrors(pool, (error: Error) => {
              logger.error({ error }, "PostgreSQL transaction pool connection failed");
            });
            if (countSql) {
              instrumentPgPool(pool);
            }
            return pool;
          },
        },
        {
          provide: DBOS_DATASOURCE,
          inject: [DBOS_DATASOURCE_POOL],
          // Nest owns the pool and closes it after DBOS stops.
          useFactory: (pool: Pool) =>
            new DrizzleDataSource("zaytra-transactions", pool, {}, DBOS_TRANSACTION_SCHEMA),
        },
        DatabaseLifecycle,
      ],
      exports: [DATABASE_CLIENT, DATABASE_CONNECTION_OPTIONS, DBOS_DATASOURCE],
    };
  }
}
