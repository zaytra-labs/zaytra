import type { Pool } from "pg";
import type { Database } from "../infrastructure/db/database.js";
import { RepositoryTransactionManager } from "./RepositoryTransactionManager.js";
import { ApplicationRepository } from "./ApplicationRepository.js";
import { WorkflowDefinitionRepository } from "./WorkflowDefinitionRepository.js";
import { ExecutorRepository } from "./ExecutorRepository.js";
import { WorkflowRunRepository } from "./WorkflowRunRepository.js";

import { ControlRepository } from "./ControlRepository.js";
import { HistoryRetentionRepository } from "./HistoryRetentionRepository.js";

export class Repository {
  readonly control: ControlRepository;
  readonly txManager: RepositoryTransactionManager;
  readonly applications: ApplicationRepository;
  readonly definitions: WorkflowDefinitionRepository;
  readonly executors: ExecutorRepository;
  readonly runs: WorkflowRunRepository;
  readonly history: HistoryRetentionRepository;

  readonly client: Pool;
  readonly listenerClient: Pool;

  private constructor(
    db: Database,
    client: Pool,
    listenerClient: Pool,
    businessClient: Pool,
    systemSchema: string,
  ) {
    this.client = client;
    this.listenerClient = listenerClient;
    this.txManager = new RepositoryTransactionManager(db);
    this.control = new ControlRepository(this.txManager);
    this.applications = new ApplicationRepository(this.txManager);
    this.definitions = new WorkflowDefinitionRepository(this.txManager);
    this.executors = new ExecutorRepository(this.txManager);
    this.runs = new WorkflowRunRepository(this.txManager);
    this.history = new HistoryRetentionRepository(client, businessClient, systemSchema);
  }

  static create(
    db: Database,
    client: Pool,
    listenerClient: Pool,
    businessClient: Pool,
    systemSchema: string,
  ): Repository {
    return new Repository(db, client, listenerClient, businessClient, systemSchema);
  }
}
