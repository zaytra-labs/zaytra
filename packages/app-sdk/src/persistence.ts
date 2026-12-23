import { AsyncLocalStorage } from "node:async_hooks";
import { PgDialect } from "drizzle-orm/pg-core";
import type { SQL } from "drizzle-orm";
import { createTransactionalStep, type DrizzleDataSource } from "@zaytra/workflow-runtime";
import type { AppHostContext } from "./index.js";

export interface AppSqlClient {
  query<T extends object = Record<string, unknown>>(
    text: string,
    values?: unknown[],
  ): Promise<{ rows: T[] }>;
}
export interface AppSqlConnection extends AppSqlClient {
  release(): void;
}
export interface AppSqlPool extends AppSqlClient {
  connect(): Promise<AppSqlConnection>;
}
export interface AppQueryClient {
  query<T extends object = Record<string, unknown>>(statement: SQL): Promise<{ rows: T[] }>;
}
export interface AppTransactionDatabase {
  execute<T extends object>(
    statement: SQL,
  ): Promise<{
    rows: T[];
    fields?: readonly { name: string; dataTypeID: number }[];
  }>;
}
const dialect = new PgDialect();
function adapter(client: AppSqlClient): AppQueryClient {
  return {
    query: (statement) => {
      const query = dialect.sqlToQuery(statement);
      return client.query(query.sql, query.params);
    },
  };
}
export function requireAppSqlPool(host: Pick<AppHostContext, "databaseClient">): AppSqlPool {
  const client = host.databaseClient as Partial<AppSqlPool> | null;
  if (!client || typeof client.query !== "function" || typeof client.connect !== "function") {
    throw new TypeError("APP_DATABASE_POOL_REQUIRED");
  }
  return client as AppSqlPool;
}
export function requireAppTransactionDataSource(
  host: Pick<AppHostContext, "transactionDataSource">,
): DrizzleDataSource<AppTransactionDatabase> {
  const source = host.transactionDataSource as Partial<
    DrizzleDataSource<AppTransactionDatabase>
  > | null;
  if (!source || typeof source.runTransaction !== "function") {
    throw new TypeError("APP_TRANSACTION_DATASOURCE_REQUIRED");
  }
  return source as DrizzleDataSource<AppTransactionDatabase>;
}

/** Repositories always use the active connection, including the DBOS atomic checkpoint transaction. */
export class AppDatabase {
  private readonly current = new AsyncLocalStorage<AppQueryClient>();
  readonly pool: AppQueryClient;
  constructor(private readonly client: AppSqlPool) {
    const direct = adapter(client);
    this.pool = { query: (statement) => (this.current.getStore() ?? direct).query(statement) };
  }
  runWithExistingTransaction<T>(
    database: AppTransactionDatabase,
    callback: () => Promise<T>,
  ): Promise<T> {
    if (this.current.getStore()) {
      throw new Error("APP_TRANSACTION_ALREADY_ACTIVE");
    }
    return this.current.run(
      {
        query: async <Row extends object>(statement: SQL) => {
          const result = await database.execute<Row>(statement);
          // Drizzle raw execution leaves SQL timestamps as strings, unlike the pg pool.
          // Decode by PostgreSQL type metadata so JSON payloads and text stay untouched.
          const timestampFields = result.fields?.filter(
            (field) => field.dataTypeID === 1114 || field.dataTypeID === 1184,
          );
          for (const row of result.rows) {
            for (const field of timestampFields ?? []) {
              const values = row as Record<string, unknown>;
              const value = values[field.name];
              if (typeof value === "string") {
                values[field.name] = new Date(value);
              }
            }
          }
          return result;
        },
      },
      callback,
    );
  }
  protected async run<T>(callback: (tx: AppQueryClient) => Promise<T>): Promise<T> {
    const active = this.current.getStore();
    if (active) {
      return callback(active);
    }
    const connection = await this.client.connect();
    const tx = adapter(connection);
    try {
      await connection.query("BEGIN");
      const result = await this.current.run(tx, () => callback(tx));
      await connection.query("COMMIT");
      return result;
    } catch (error) {
      try {
        await connection.query("ROLLBACK");
      } catch {
        /* Preserve the original failure. */
      }
      throw error;
    } finally {
      connection.release();
    }
  }
}
export interface AppTransactionHost {
  readonly database: AppDatabase;
  readonly dataSource: DrizzleDataSource<AppTransactionDatabase>;
}
export function AppTransactionalStep(): MethodDecorator {
  return createTransactionalStep<AppTransactionHost, AppTransactionDatabase>({
    txManager: (self) => self.database,
    dataSource: (self) => self.dataSource,
  });
}
