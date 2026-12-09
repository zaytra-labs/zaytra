import { InvalidationScope, projectTags } from "@zaytra/cache";
import { eq } from "drizzle-orm";
import { project } from "./models/project.js";
import type { TransactionManager } from "@zaytra/service-runtime";
import { getContext, type ServiceContext } from "../context/index.js";
import type { Database } from "../infrastructure/db/database.js";

/**
 * Base repository class that provides access to database and context
 * All repositories should extend this class to get automatic projectId from context
 */
export abstract class BaseRepository {
  constructor(
    protected readonly db: Database,
    protected readonly txManager: TransactionManager<Database>,
  ) {}

  protected async touchProject(projectId: string): Promise<void> {
    if (!InvalidationScope.active()) throw new Error("CACHE_INVALIDATION_OUTSIDE_TRANSACTION");
    const [row] = await this.connection
      .select({ name: project.name })
      .from(project)
      .where(eq(project.id, projectId))
      .for("share");
    if (row)
      InvalidationScope.touch(projectTags.project(projectId), projectTags.projectName(row.name));
  }

  /**
   * Get active connection (transaction if in tx, otherwise db)
   * ALL queries should use this getter instead of this.db
   */
  protected get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  /**
   * Get current service context from async local storage
   */
  protected get ctx(): ServiceContext {
    return getContext();
  }

  /**
   * Get project name from async local storage context
   */
  protected get projectName(): string | undefined {
    return this.ctx.projectName;
  }
}
