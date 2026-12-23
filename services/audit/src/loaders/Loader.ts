import type DataLoader from "dataloader";
import type { Repository } from "../repositories/Repository.js";
import type { AuditEntryRecord, AuditOperationRecord } from "../repositories/models/index.js";
import type { AuditCommentRecord } from "../repositories/models/index.js";
import { AuditCommentLoader } from "./AuditCommentLoader.js";
import { AuditEntryLoader } from "./AuditEntryLoader.js";

export class Loader {
  readonly organizationEntry: AuditEntryLoader;
  readonly auditEntry: DataLoader<string, AuditEntryRecord | null>;
  readonly auditEntryOperations: DataLoader<string, AuditOperationRecord[]>;
  readonly auditComment: DataLoader<string, AuditCommentRecord | null>;

  constructor(repository: Repository, organizationId: string, projectId?: string) {
    this.organizationEntry = new AuditEntryLoader(repository, organizationId, null);
    const auditEntryLoader = new AuditEntryLoader(repository, organizationId, projectId ?? "");
    this.auditEntry = auditEntryLoader.entry;
    this.auditEntryOperations = auditEntryLoader.operations;
    this.auditComment = new AuditCommentLoader(repository, organizationId, projectId ?? "").comment;
  }
}
