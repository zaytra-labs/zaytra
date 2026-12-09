import { sql } from "drizzle-orm";
import type { Database } from "../db/database.js";

export interface UrlUploadReference {
  readonly organizationId: string;
  readonly projectId: string;
  readonly jobId: string;
}

interface ActivityEntry {
  readonly reference: UrlUploadReference;
  revision: string | null;
  readonly listeners: Set<() => void>;
}

/** Shared polling of active job revisions; the state is read by resolvers after a signal. */
export class UrlUploadActivity {
  private readonly entries = new Map<string, ActivityEntry>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private polling: Promise<void> | undefined;
  private closed = false;

  constructor(private readonly database: Database) {}

  async subscribe(reference: UrlUploadReference): Promise<AsyncIterableIterator<void>> {
    if (this.closed) {
      throw new Error("Job activity hub is closed");
    }
    const key = activityKey(reference);
    let entry = this.entries.get(key);
    if (!entry) {
      const revisions = await this.readRevisions([reference]);
      if (this.closed) {
        throw new Error("Job activity hub is closed");
      }
      entry = this.entries.get(key) ?? {
        reference,
        revision: revisions.get(key) ?? null,
        listeners: new Set(),
      };
      this.entries.set(key, entry);
    }
    const subscribedEntry = entry;
    let stopped = false;
    let pending = true;
    const waiters: Array<(result: IteratorResult<void>) => void> = [];
    const done: IteratorResult<void> = { done: true, value: undefined };
    const pulse: IteratorResult<void> = { done: false, value: undefined };
    const finish = () => {
      if (stopped) {
        return done;
      }
      stopped = true;
      subscribedEntry.listeners.delete(listener);
      if (subscribedEntry.listeners.size === 0) {
        this.entries.delete(key);
      }
      if (this.entries.size === 0) {
        clearTimeout(this.timer);
        this.timer = undefined;
      }
      for (const resolve of waiters.splice(0)) {
        resolve(done);
      }
      return done;
    };
    const listener = () => {
      if (this.closed) {
        finish();
        return;
      }
      if (stopped) {
        return;
      }
      const resolve = waiters.shift();
      if (resolve) {
        resolve(pulse);
      } else {
        pending = true;
      }
    };
    subscribedEntry.listeners.add(listener);
    this.schedule();
    return {
      next: async () => {
        if (stopped) {
          return done;
        }
        if (pending) {
          pending = false;
          return pulse;
        }
        return new Promise<IteratorResult<void>>((resolve) => waiters.push(resolve));
      },
      return: async () => finish(),
      throw: async (error: unknown) => {
        finish();
        throw error;
      },
      [Symbol.asyncIterator](this: AsyncIterableIterator<void>) {
        return this;
      },
    };
  }

  async close(): Promise<void> {
    this.closed = true;
    clearTimeout(this.timer);
    this.timer = undefined;
    for (const entry of this.entries.values()) {
      for (const listener of entry.listeners) {
        listener();
      }
    }
    this.entries.clear();
    await this.polling;
  }

  private schedule(): void {
    if (this.closed || this.timer || this.polling || this.entries.size === 0) {
      return;
    }
    this.timer = setTimeout(() => {
      this.timer = undefined;
      this.polling = this.poll().finally(() => {
        this.polling = undefined;
        this.schedule();
      });
    }, 250);
    this.timer.unref();
  }

  private async poll(): Promise<void> {
    const entries = [...this.entries.values()];
    for (let offset = 0; offset < entries.length && !this.closed; offset += 200) {
      const batch = entries.slice(offset, offset + 200);
      try {
        const revisions = await this.readRevisions(batch.map((entry) => entry.reference));
        if (this.closed) {
          return;
        }
        for (const entry of batch) {
          const key = activityKey(entry.reference);
          if (this.entries.get(key) !== entry) {
            continue;
          }
          const revision = revisions.get(key) ?? null;
          if (revision === entry.revision) {
            continue;
          }
          entry.revision = revision;
          for (const listener of entry.listeners) {
            listener();
          }
        }
      } catch {
        // After a database failure, retry the read without losing the last observed revision.
        return;
      }
    }
  }

  private async readRevisions(references: readonly UrlUploadReference[]) {
    const values = references.map(
      ({ organizationId, projectId, jobId }) =>
        sql`(${organizationId}::uuid, ${projectId}::uuid, ${jobId}::uuid)`,
    );
    const rows = (
      await this.database.execute<{
        organization_id: string;
        project_id: string;
        id: string;
        revision: string;
      }>(sql`
      SELECT job.organization_id, job.project_id, job.id, job.activity_revision::text AS revision
      FROM media.url_upload_job AS job
      JOIN (VALUES ${sql.join(values, sql`, `)}) AS requested(organization_id, project_id, id)
        ON job.organization_id = requested.organization_id AND job.project_id = requested.project_id AND job.id = requested.id
    `)
    ).rows;
    return new Map(
      rows.map((row) => [`${row.organization_id}:${row.project_id}:${row.id}`, row.revision]),
    );
  }
}

function activityKey(reference: UrlUploadReference): string {
  return `${reference.organizationId.toLowerCase()}:${reference.projectId.toLowerCase()}:${reference.jobId.toLowerCase()}`;
}
