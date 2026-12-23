import { z } from "zod";
import type { DomainEvent, EventFailure } from "@zaytra/event-contracts";
import { auditRecordDigest, parseAuditEvent, type AuditEntryInput } from "./AuditEvent.js";
import { AuditEventRejectedError } from "./AuditEventRejectedError.js";

interface Store {
  recordedDigests(ids: string[], instanceId?: string): Promise<Map<string, string>>;
  append(input: AuditEntryInput): Promise<unknown>;
}
type Outcome = { eventId: string; success: true } | (EventFailure & { success: false });
type Owners = (organizationId: string, ids: string[]) => Promise<string[]>;

function failed(eventId: string, retryable: boolean): Outcome {
  return {
    eventId,
    success: false,
    retryable,
    code: retryable ? "AUDIT_EVENT_INGEST_FAILED" : "AUDIT_EVENT_REJECTED",
    message: retryable
      ? "Audit storage or ownership lookup unavailable"
      : "Invalid or conflicting audit fact",
  };
}

// Inspect only structured PostgreSQL codes, including Drizzle's wrapped driver error.
function retryableWrite(error: unknown): boolean {
  for (let depth = 0; depth < 5 && error && typeof error === "object"; depth++) {
    if (error instanceof AuditEventRejectedError) {
      return false;
    }
    const cause = error as { code?: unknown; constraint?: unknown; cause?: unknown };
    if (cause.code === "23505" && cause.constraint === "audit_entries_subject_sequence_unique") {
      return false;
    }
    if (typeof cause.code === "string" && /^(22|23)[A-Z0-9]{3}$/.test(cause.code)) {
      return false;
    }
    error = cause.cause;
  }
  return true;
}

// Share capacity across concurrent deliveries in the same worker.
export class AuditIngestion {
  private readonly queue: Array<() => void> = [];
  private available: number;
  constructor(
    private readonly store: Store,
    private readonly owners: Owners,
    capacity = 4,
  ) {
    this.available = capacity;
  }

  private async limited<T>(work: () => Promise<T>): Promise<T> {
    if (this.available > 0) {
      this.available--;
    } else {
      await new Promise<void>((resolve) => this.queue.push(resolve));
    }
    try {
      return await work();
    } finally {
      const wake = this.queue.shift();
      if (wake) {
        wake();
      } else {
        this.available++;
      }
    }
  }

  async ingest(events: DomainEvent[], trusted: boolean[]): Promise<Outcome[]> {
    const results: Outcome[] = events.map((event) => failed(event.eventId, false));
    const valid = new Map<number, AuditEntryInput>();
    for (const [index, event] of events.entries()) {
      if (!trusted[index]) {
        continue;
      }
      try {
        const input = parseAuditEvent(event);
        if (
          ((!input.platform || input.organizationId) &&
            !z.uuid().safeParse(input.organizationId).success) ||
          (input.projectId !== null && !z.uuid().safeParse(input.projectId).success)
        ) {
          continue;
        }
        valid.set(index, input);
      } catch (error) {
        if (!(error instanceof z.ZodError || error instanceof AuditEventRejectedError)) {
          results[index] = failed(event.eventId, true);
        }
      }
    }
    if (!valid.size) {
      return results;
    }
    const batches = new Map<string | undefined, string[]>();
    for (const { instanceId, eventId } of valid.values()) {
      const ids = batches.get(instanceId) ?? [];
      ids.push(eventId);
      batches.set(instanceId, ids);
    }
    const receipts = new Map<string | undefined, Map<string, string>>();
    await Promise.all(
      [...batches].map(async ([instanceId, ids]) => {
        try {
          receipts.set(
            instanceId,
            await this.limited(() => this.store.recordedDigests(ids, instanceId)),
          );
        } catch {
          // Only the affected batch needs to retry.
        }
      }),
    );
    const projects = new Map<string, Set<string>>();
    for (const [index, input] of valid) {
      const { organizationId, projectId, eventId } = input;
      const known = receipts.get(input.instanceId);
      if (!known) {
        results[index] = failed(eventId, true);
        valid.delete(index);
      } else if (known.has(eventId)) {
        if (known.get(eventId) === auditRecordDigest(input)) {
          results[index] = { eventId, success: true };
        }
        valid.delete(index);
      } else if (projectId) {
        const ids = projects.get(organizationId) ?? new Set<string>();
        ids.add(projectId);
        projects.set(organizationId, ids);
      }
    }
    const confirmed = new Map<string, Set<string>>();
    await Promise.all(
      [...projects].map(async ([org, ids]) => {
        try {
          const values = [...ids];
          const found = new Set<string>();
          for (let offset = 0; offset < values.length; offset += 500) {
            for (const id of await this.limited(() =>
              this.owners(org, values.slice(offset, offset + 500)),
            )) {
              found.add(id);
            }
          }
          confirmed.set(org, found);
        } catch {
          /* Missing result is a temporary failure for this organization only. */
        }
      }),
    );
    await Promise.all(
      [...valid].map(async ([index, input]) => {
        const { eventId, organizationId, projectId } = input;
        if (projectId && !confirmed.get(organizationId)?.has(projectId)) {
          results[index] = failed(eventId, !confirmed.has(organizationId));
          return;
        }
        try {
          await this.limited(() => this.store.append(input));
          results[index] = { eventId, success: true };
        } catch (error) {
          results[index] = failed(eventId, retryableWrite(error));
        }
      }),
    );
    return results;
  }
}
