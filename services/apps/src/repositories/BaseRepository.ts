import { InvalidationScope } from "@zaytra/cache";
import type { TransactionManager } from "@zaytra/service-runtime";
import { eq } from "drizzle-orm";
import { installationTags } from "../cache/installationContextCache.js";
import { getContext, type ServiceContext } from "../context/index.js";
import type { Database } from "../infrastructure/db/database.js";
import { appInstallations } from "./models/index.js";

export abstract class BaseRepository {
  constructor(
    protected readonly db: Database,
    protected readonly txManager: TransactionManager<Database>,
  ) {}

  /** Fails before the write when it runs outside a transaction that records tag versions. */
  protected assertInvalidationScope(): void {
    if (!InvalidationScope.active()) {
      throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
    }
  }

  /**
   * Touches the cached contexts of an installation after a write to one of its child rows
   * (scopes). The row is read in the same transaction, like `touchProject` in project.
   */
  protected async touchInstallation(installationId: string): Promise<void> {
    this.assertInvalidationScope();
    const [row] = await this.connection
      .select({
        id: appInstallations.id,
        projectId: appInstallations.projectId,
        appCode: appInstallations.appCode,
      })
      .from(appInstallations)
      .where(eq(appInstallations.id, installationId))
      .limit(1);
    if (row) {
      InvalidationScope.touch(...installationTags(row));
    }
  }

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
