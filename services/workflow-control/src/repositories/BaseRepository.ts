import { eq } from "drizzle-orm";
import type { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";
import { application } from "./models/index.js";
import { RepositoryError } from "./common.js";

export abstract class BaseRepository {
  constructor(protected readonly txManager: TransactionManager<Database>) {}

  protected get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  protected requireTransaction(): void {
    if (!this.txManager.isInTransaction()) {
      throw new RepositoryError("TRANSACTION_REQUIRED", "Row locks require an active transaction");
    }
  }

  /** Common lock order: application → target → operation. */
  protected async lockApplication(applicationId: string) {
    this.requireTransaction();
    const [row] = await this.connection
      .select()
      .from(application)
      .where(eq(application.id, applicationId))
      .for("update");
    if (!row) {
      throw new RepositoryError("NOT_FOUND", "Application not found");
    }
    return row;
  }
}
