import { sql } from "drizzle-orm";
import type { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";

export abstract class BaseRepository {
  constructor(
    protected readonly db: Database,
    protected readonly txManager: TransactionManager<Database>,
  ) {}

  /** The row query, reverse-page probe and unbounded count share a snapshot. */
  protected readPage<T>(read: () => Promise<T>): Promise<T> {
    return this.txManager.run(async () => {
      await this.connection.execute(
        sql`set transaction isolation level repeatable read, read only`,
      );
      return read();
    });
  }

  protected get connection(): Database {
    return this.txManager.getConnection() as Database;
  }
}
