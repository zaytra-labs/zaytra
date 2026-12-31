import type { TransactionManager } from "@zaytra/service-runtime";
import { getContext, type ServiceContext } from "../context/index.js";
import type { Database } from "../infrastructure/db/database.js";

export abstract class BaseRepository {
  constructor(
    protected readonly db: Database,
    protected readonly txManager: TransactionManager<Database>,
  ) {}

  protected get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  /**
   * Request-scoped service context.
   *
   * Internal lifecycle repositories may continue to use explicit project IDs,
   * while GraphQL-facing methods must use this context-derived project.
   */
  protected get ctx(): ServiceContext {
    return getContext();
  }

  /**
   * Trusted current project ID populated by the admin context middleware.
   */
  protected get projectId(): string {
    return this.ctx.project.id;
  }
}
