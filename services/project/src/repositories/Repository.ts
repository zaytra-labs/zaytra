import { TransactionManager, type DrizzleDataSource } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";
import { ProjectRepository } from "./project/ProjectRepository.js";
import { LocaleRepository } from "./locale/LocaleRepository.js";
import { ProjectSettingsRepository } from "./projectSettings/ProjectSettingsRepository.js";

export interface RepositoryConfig {
  db: Database;
  dbosDataSource: DrizzleDataSource<Database>;
}

export class Repository {
  public readonly project: ProjectRepository;
  public readonly locale: LocaleRepository;
  public readonly projectSettings: ProjectSettingsRepository;

  private readonly database: Database;

  public get db(): Database {
    return this.txManager.getConnection() as Database;
  }

  /** Transaction Manager - used by Kernel to wrap scripts in transactions */
  public readonly txManager: TransactionManager<Database>;
  public readonly dbosDataSource: DrizzleDataSource<Database>;

  private constructor(
    db: Database,
    txManager: TransactionManager<Database>,
    dbosDataSource: DrizzleDataSource<Database>,
  ) {
    this.database = db;
    this.txManager = txManager;
    this.dbosDataSource = dbosDataSource;

    this.project = new ProjectRepository(this.database, this.txManager);
    this.locale = new LocaleRepository(this.database, this.txManager);
    this.projectSettings = new ProjectSettingsRepository(this.database, this.txManager);
  }

  static async create(config: RepositoryConfig): Promise<Repository> {
    const txManager = TransactionManager.forService("project", config.db);
    return new Repository(config.db, txManager, config.dbosDataSource);
  }

  async close(): Promise<void> {
    // Connection pool is managed by DatabaseModule
  }
}
