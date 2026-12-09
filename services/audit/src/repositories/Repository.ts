import { TransactionManager } from "@zaytra/service-runtime";
import type { Database } from "../infrastructure/db/database.js";
import { AuditActivityRepository } from "./AuditActivityRepository.js";
import { AuditCommentRepository } from "./AuditCommentRepository.js";
import { AuditEntryRepository } from "./AuditEntryRepository.js";

export class Repository {
  readonly txManager: TransactionManager<Database>;
  readonly entries: AuditEntryRepository;
  readonly comments: AuditCommentRepository;
  readonly activity: AuditActivityRepository;

  private constructor(db: Database, txManager: TransactionManager<Database>) {
    this.txManager = txManager;
    this.entries = new AuditEntryRepository(db, txManager);
    this.comments = new AuditCommentRepository(db, txManager);
    this.activity = new AuditActivityRepository(db, txManager);
  }

  static create(db: Database): Repository {
    return new Repository(db, new TransactionManager(db));
  }
}
