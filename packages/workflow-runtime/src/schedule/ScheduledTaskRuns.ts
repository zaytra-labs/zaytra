import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import type { Pool } from "pg";

/** A scheduled task bucket: task, scope (`global` or an identifier) and period. */
export interface ScheduledTaskSlot {
  readonly task: string;
  readonly scope: string;
  readonly bucket: string;
}

/** An occupied bucket and the attempt number. */
export interface ScheduledTaskRun extends ScheduledTaskSlot {
  readonly attempt: number;
  /**
   * Attempt identity. `startScheduledWorkflow` passes it in idempotency `source: "workflow"`, and
   * the broker derives a deterministic DBOS workflow ID from it: a repeated start lands in the same
   * one.
   */
  readonly workflowId: string;
}

export interface ScheduledTaskOptions {
  /** Bucket scope: `global` or an identifier of a project, organization, etc. */
  readonly scope?: string;
  /** Bucket length: one bucket is executed at most once. */
  readonly periodMs: number;
  /**
   * Attempt lease: longer than one workflow pass. An attempt not marked as done before the end of
   * the lease is retried by the next tick with a new number.
   */
  readonly leaseMs: number;
  readonly now?: number;
}

/** Marks older than this period are deleted when buckets of the same task are occupied. */
const SCHEDULED_TASK_RUN_RETENTION = "14 days";

type Queryable = Pick<Pool, "query">;

/** Start of the `periodMs` bucket that `now` falls into, in ISO UTC format. */
export function scheduledTaskBucket(now: number, periodMs: number): string {
  if (!Number.isSafeInteger(periodMs) || periodMs <= 0) {
    throw new Error(`Invalid scheduled task period: ${periodMs}`);
  }
  return fromEpochMilliseconds(Math.floor(now / periodMs) * periodMs);
}

/** Deterministic workflow ID of an attempt: a retry of an unconfirmed start uses the same ID. */
export function scheduledTaskWorkflowId(slot: ScheduledTaskSlot, attempt: number): string {
  return `${slot.task}:scheduled:${slot.scope}:${slot.bucket}:${attempt}`;
}

/**
 * Scheduled task buckets in `workflow_runtime.scheduled_task_run` of the workflows system database.
 *
 * A bucket is occupied by an insert before the workflow starts, so a repeated tick, a process
 * restart or a second scheduler instance do not repeat the bucket's work even when the DBOS history
 * has already been deleted. DBOS status is not read to decide "whether to start".
 */
export class ScheduledTaskRuns {
  constructor(private readonly database: Queryable) {}

  /**
   * Occupies a bucket; `null` means the bucket is already occupied by a live attempt or done. A
   * `RUNNING` row with an expired lease (the workflow did not reach the end) is occupied with the
   * next attempt. It also deletes marks of this task older than 14 days.
   */
  async claim(slot: ScheduledTaskSlot, leaseMs: number): Promise<ScheduledTaskRun | null> {
    if (!Number.isSafeInteger(leaseMs) || leaseMs <= 0) {
      throw new Error(`Invalid scheduled task lease: ${leaseMs}`);
    }
    await this.database.query(
      `DELETE FROM workflow_runtime.scheduled_task_run
       WHERE task = $1 AND claimed_at < clock_timestamp() - $2::interval`,
      [slot.task, SCHEDULED_TASK_RUN_RETENTION],
    );
    const { rows } = await this.database.query<{ attempt: number }>(
      `INSERT INTO workflow_runtime.scheduled_task_run AS r
         (task, scope, bucket, state, attempt, lease_until)
       VALUES ($1, $2, $3, 'RUNNING', 1, clock_timestamp() + $4 * interval '1 millisecond')
       ON CONFLICT (task, scope, bucket) DO UPDATE
         SET attempt = r.attempt + 1, claimed_at = clock_timestamp(),
             lease_until = excluded.lease_until
         WHERE r.state = 'RUNNING' AND r.lease_until <= clock_timestamp()
       RETURNING attempt`,
      [slot.task, slot.scope, slot.bucket, leaseMs],
    );
    const attempt = rows[0]?.attempt;
    return attempt === undefined
      ? null
      : { ...slot, attempt, workflowId: scheduledTaskWorkflowId(slot, attempt) };
  }

  /**
   * The start was not confirmed (an error or a lost broker response): the lease is released and the
   * attempt number is rolled back, so that the next tick occupies the bucket with the same attempt
   * and retries the start with the same workflow ID. If the broker managed to accept the first
   * start, the retry joins it.
   */
  async release(run: ScheduledTaskRun): Promise<void> {
    await this.database.query(
      `UPDATE workflow_runtime.scheduled_task_run
       SET lease_until = clock_timestamp(), attempt = attempt - 1
       WHERE task = $1 AND scope = $2 AND bucket = $3 AND attempt = $4 AND state = 'RUNNING'`,
      [run.task, run.scope, run.bucket, run.attempt],
    );
  }

  /** Marks the bucket as done; called as the last step of this attempt's workflow. */
  async complete(run: ScheduledTaskRun): Promise<void> {
    await this.database.query(
      `UPDATE workflow_runtime.scheduled_task_run
       SET state = 'DONE', completed_at = clock_timestamp()
       WHERE task = $1 AND scope = $2 AND bucket = $3 AND attempt = $4 AND state = 'RUNNING'`,
      [run.task, run.scope, run.bucket, run.attempt],
    );
  }

  /**
   * Scheduler tick: occupies the bucket of the current period and starts its attempt via `start`.
   * If the start is not confirmed, the lease is released and the error is rethrown. Returns `null`
   * if the bucket is already occupied or done.
   */
  async start(
    task: string,
    options: ScheduledTaskOptions,
    start: (run: ScheduledTaskRun) => Promise<unknown>,
  ): Promise<ScheduledTaskRun | null> {
    const slot: ScheduledTaskSlot = {
      task,
      scope: options.scope ?? "global",
      bucket: scheduledTaskBucket(options.now ?? Date.now(), options.periodMs),
    };
    const run = await this.claim(slot, options.leaseMs);
    if (!run) {
      return null;
    }
    try {
      await start(run);
    } catch (error) {
      // A failed lease release does not lose the bucket: after the lease ends, the next attempt
      // occupies it.
      await this.release(run).catch(() => undefined);
      throw error;
    }
    return run;
  }
}
