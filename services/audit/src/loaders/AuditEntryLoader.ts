import DataLoader from "dataloader";
import type { Repository } from "../repositories/Repository.js";
import type { AuditEntryRecord, AuditOperationRecord } from "../repositories/models/index.js";

export class AuditEntryLoader {
  readonly entry: DataLoader<string, AuditEntryRecord | null>;
  readonly operations: DataLoader<string, AuditOperationRecord[]>;

  constructor(repository: Repository, organizationId: string, projectId: string) {
    this.entry = new DataLoader<string, AuditEntryRecord | null>(async (eventIds) => {
      const entries = await repository.entries.findByEventIds(eventIds, organizationId, projectId);
      const entriesById = new Map(entries.map((entry) => [entry.eventId, entry]));
      return eventIds.map((eventId) => entriesById.get(eventId) ?? null);
    });

    this.operations = new DataLoader<string, AuditOperationRecord[]>(async (eventIds) => {
      const operations = await repository.entries.findOperationsByEventIds(eventIds);
      return eventIds.map((eventId) => operations.get(eventId) ?? []);
    });
  }
}
