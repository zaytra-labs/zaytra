import type { Pool } from "pg";
import type { Database } from "../infrastructure/db/database.js";
import { RepositoryTransactionManager } from "./RepositoryTransactionManager.js";
import { ApplicationRepository } from "./ApplicationRepository.js";
import { ExecutorRepository } from "./ExecutorRepository.js";

import { ControlRepository } from "./ControlRepository.js";

export class Repository {
  readonly control: ControlRepository;
  readonly txManager: RepositoryTransactionManager;
  readonly applications: ApplicationRepository;
  readonly executors: ExecutorRepository;

  readonly client: Pool;
  readonly listenerClient: Pool;

  private constructor(db: Database, client: Pool, listenerClient: Pool) {
    this.client = client;
    this.listenerClient = listenerClient;
    this.txManager = new RepositoryTransactionManager(db);
    this.control = new ControlRepository(this.txManager);
    this.applications = new ApplicationRepository(this.txManager);
    this.executors = new ExecutorRepository(this.txManager);
  }

  static create(db: Database, client: Pool, listenerClient: Pool): Repository {
    return new Repository(db, client, listenerClient);
  }
}
