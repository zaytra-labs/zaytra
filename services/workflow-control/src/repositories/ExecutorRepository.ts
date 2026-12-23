import { and, eq, inArray, isNull, sql } from "drizzle-orm";
import { BaseRepository } from "./BaseRepository.js";
import { executor as table, type NewExecutor } from "./models/index.js";
import { RepositoryError } from "./common.js";
export type RegisterExecutor = Pick<
  NewExecutor,
  "applicationId" | "id" | "executorId" | "applicationVersion" | "runtime" | "instance"
>;

const lifecycleColumns = {
  id: table.id,
  executorId: table.executorId,
  applicationVersion: table.applicationVersion,
  state: table.state,
};

export class ExecutorRepository extends BaseRepository {
  async findById(applicationId: string, id: string) {
    return (
      (
        await this.connection
          .select()
          .from(table)
          .where(and(eq(table.applicationId, applicationId), eq(table.id, id)))
      )[0] ?? null
    );
  }

  async findLifecycleTarget(applicationId: string, id: string) {
    return (
      (
        await this.connection
          .select(lifecycleColumns)
          .from(table)
          .where(and(eq(table.applicationId, applicationId), eq(table.id, id)))
          .limit(1)
      )[0] ?? null
    );
  }

  async findCurrent(applicationId: string, executorId: string) {
    return (
      (
        await this.connection
          .select(lifecycleColumns)
          .from(table)
          .where(
            and(
              eq(table.applicationId, applicationId),
              eq(table.executorId, executorId),
              isNull(table.retiredAt),
            ),
          )
      )[0] ?? null
    );
  }

  async register(input: RegisterExecutor) {
    return this.txManager.run(async () => {
      await this.lockApplication(input.applicationId);
      const [lock] = (
        await this.connection.execute(
          sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`${input.applicationId}:${input.executorId}`},0)) AS acquired`,
        )
      ).rows;
      if (!lock.acquired) {
        throw new RepositoryError("RECOVERY_IN_PROGRESS", "Executor recovery is in progress");
      }
      const existing = await this.findById(input.applicationId, input.id);
      if (existing) {
        if (
          existing.executorId !== input.executorId ||
          existing.applicationVersion !== input.applicationVersion ||
          existing.runtime !== input.runtime ||
          existing.instance !== input.instance
        ) {
          throw new RepositoryError("IDENTITY_CONFLICT", "Executor incarnation identity differs");
        }
        return existing;
      }
      await this.connection
        .update(table)
        .set({
          state: "RETIRED",
          retiredAt: sql`clock_timestamp()`,
          disconnectedAt: sql`coalesce(${table.disconnectedAt}, clock_timestamp())`,
        })
        .where(
          and(
            eq(table.applicationId, input.applicationId),
            eq(table.executorId, input.executorId),
            isNull(table.retiredAt),
          ),
        );
      return (
        await this.connection
          .insert(table)
          .values({
            applicationId: input.applicationId,
            id: input.id,
            executorId: input.executorId,
            applicationVersion: input.applicationVersion,
            runtime: input.runtime,
            instance: input.instance,
          })
          .returning()
      )[0];
    });
  }

  async heartbeat(applicationId: string, id: string) {
    return this.txManager.run(async () => {
      await this.lockApplication(applicationId);
      const row = await this.findLifecycleTarget(applicationId, id);
      if (!row) {
        throw new RepositoryError("NOT_FOUND", "Executor not found");
      }
      if (row.state === "RETIRED") {
        throw new RepositoryError("EXECUTOR_RETIRED", "Retired executor cannot send heartbeat");
      }
      if (row.state === "DEAD") {
        throw new RepositoryError(
          "INVALID_TRANSITION",
          "Dead executor must register a new incarnation",
        );
      }
      return (
        await this.connection
          .update(table)
          .set({
            lastHeartbeatAt: sql`clock_timestamp()`,
            state: "CONNECTED",
            disconnectedAt: null,
          })
          .where(
            and(
              eq(table.applicationId, applicationId),
              eq(table.id, id),
              inArray(table.state, ["CONNECTED", "DISCONNECTED"]),
              isNull(table.retiredAt),
            ),
          )
          .returning(lifecycleColumns)
      )[0];
    });
  }

  /** DEAD is set by the automatic timeout policy. */
  async setState(applicationId: string, id: string, state: "DISCONNECTED" | "DEAD" | "RETIRED") {
    return this.txManager.run(async () => {
      await this.lockApplication(applicationId);
      const row = await this.findLifecycleTarget(applicationId, id);
      if (!row) {
        throw new RepositoryError("NOT_FOUND", "Executor not found");
      }
      if (row.state === state) {
        return row;
      }
      if (row.state === "RETIRED" || (row.state === "DEAD" && state !== "RETIRED")) {
        throw new RepositoryError(
          "INVALID_TRANSITION",
          "Executor cannot return to an earlier lifecycle state",
        );
      }
      return (
        await this.connection
          .update(table)
          .set({
            state,
            disconnectedAt: sql`coalesce(${table.disconnectedAt}, clock_timestamp())`,
            retiredAt: state === "RETIRED" ? sql`clock_timestamp()` : null,
          })
          .where(and(eq(table.applicationId, applicationId), eq(table.id, id)))
          .returning(lifecycleColumns)
      )[0];
    });
  }
}
