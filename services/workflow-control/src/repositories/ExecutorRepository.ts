import { and, eq, gt, inArray, isNull, sql } from "drizzle-orm";
import {
  createQuery,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import { BaseRepository } from "./BaseRepository.js";
import { executor as table, application, type NewExecutor } from "./models/index.js";
import {
  page,
  pageLimit,
  RepositoryError,
  requireObject,
  type PageInput,
  type ExecutorState,
  type JsonObject,
} from "./common.js";

const executorQuery = createQuery(table).include(["id"]).maxLimit(100).defaultLimit(20);
export const executorRelayQuery = createRelayQuery(executorQuery, {
  name: "workflowControl.executor",
  tieBreaker: "id",
});
export type ExecutorConnectionInput = InferRelayInput<typeof executorRelayQuery>;
export interface ExecutorConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export type RegisterExecutor = Pick<
  NewExecutor,
  "applicationId" | "id" | "executorId" | "applicationVersion" | "runtime" | "instance"
> & { capabilities?: JsonObject };

/** Lifecycle fields without the potentially large capabilities document. */
const lifecycleColumns = {
  id: table.id,
  executorId: table.executorId,
  applicationVersion: table.applicationVersion,
  state: table.state,
};

export class ExecutorRepository extends BaseRepository {
  async findByInternalId(id: string) {
    return (await this.connection.select().from(table).where(eq(table.id, id)))[0] ?? null;
  }

  async getByInternalIds(ids: readonly string[]) {
    if (!ids.length) return [];
    return this.connection
      .select()
      .from(table)
      .where(inArray(table.id, [...ids]));
  }

  async getConnection(
    applicationId: string,
    input: ExecutorConnectionInput,
  ): Promise<ExecutorConnectionResult> {
    const queryScope: ExecutorConnectionInput["where"] = {
      _and: [...(input.scope ? [input.scope] : []), { applicationId: { _eq: applicationId } }],
    };
    const relayInput: ExecutorConnectionInput = {
      ...input,
      first: input.first == null && input.last == null ? 20 : input.first,
      where: input.where,
      scope: queryScope,
      orderBy: input.orderBy ?? [
        { field: "registeredAt", direction: "desc" },
        { field: "id", direction: "desc" },
      ],
    };
    const [result, totalCount] = await Promise.all([
      executorRelayQuery.execute(this.connection, relayInput),
      executorRelayQuery.count(this.connection, { where: input.where, scope: queryScope }),
    ]);
    return {
      edges: result.edges.map(({ cursor, node }) => ({ cursor, nodeId: node.id })),
      pageInfo: result.pageInfo,
      totalCount,
    };
  }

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

  /** Lifecycle checks do not need the executor capabilities document. */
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

  async getByIds(applicationId: string, ids: readonly string[]) {
    if (!ids.length) return [];
    return this.connection
      .select()
      .from(table)
      .where(and(eq(table.applicationId, applicationId), inArray(table.id, [...ids])));
  }

  async list(
    applicationId: string,
    input: PageInput & {
      state?: ExecutorState;
      executorId?: string;
      applicationVersion?: string;
      runtime?: string;
      activeOnly?: boolean;
    } = {},
  ) {
    const limit = pageLimit(input.limit);
    const rows = await this.connection
      .select()
      .from(table)
      .where(
        and(
          eq(table.applicationId, applicationId),
          input.after === undefined ? undefined : gt(table.id, input.after),
          input.state === undefined ? undefined : eq(table.state, input.state),
          input.executorId === undefined ? undefined : eq(table.executorId, input.executorId),
          input.applicationVersion === undefined
            ? undefined
            : eq(table.applicationVersion, input.applicationVersion),
          input.runtime === undefined ? undefined : eq(table.runtime, input.runtime),
          input.activeOnly ? isNull(table.retiredAt) : undefined,
        ),
      )
      .orderBy(table.id)
      .limit(limit + 1);
    return page(rows, limit, (row) => row.id);
  }

  /** Only candidates for checking: heartbeat expiry does not prove that the process stopped. */
  async listHeartbeatExpired(applicationId: string, input: PageInput = {}) {
    const limit = pageLimit(input.limit);
    const rows = await this.connection
      .select({ executor: table })
      .from(table)
      .innerJoin(application, eq(application.id, table.applicationId))
      .where(
        and(
          eq(table.applicationId, applicationId),
          eq(application.enabled, true),
          inArray(table.state, ["CONNECTED", "DISCONNECTED"]),
          sql`${table.lastHeartbeatAt} < clock_timestamp() - make_interval(secs => ${application.executorTimeoutSeconds})`,
          input.after === undefined ? undefined : gt(table.id, input.after),
        ),
      )
      .orderBy(table.id)
      .limit(limit + 1);
    return page(
      rows.map((row) => row.executor),
      limit,
      (row) => row.id,
    );
  }

  /**
   * The calling code confirms that the replacement is allowed; the previous incarnation is kept.
   */
  async register(input: RegisterExecutor) {
    requireObject(input.capabilities ?? {});
    return this.txManager.run(async () => {
      await this.lockApplication(input.applicationId);
      const [lock] = (
        await this.connection.execute(
          sql`SELECT pg_try_advisory_xact_lock(hashtextextended(${`${input.applicationId}:${input.executorId}`},0)) AS acquired`,
        )
      ).rows;
      if (!lock.acquired)
        throw new RepositoryError("RECOVERY_IN_PROGRESS", "Executor recovery is in progress");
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
            capabilities: input.capabilities ?? {},
          })
          .returning()
      )[0];
    });
  }

  /** Unchanged capabilities are stored when the connection registers and are not rewritten here. */
  async heartbeat(applicationId: string, id: string) {
    return this.txManager.run(async () => {
      await this.lockApplication(applicationId);
      const row = await this.findLifecycleTarget(applicationId, id);
      if (!row) throw new RepositoryError("NOT_FOUND", "Executor not found");
      if (row.state === "RETIRED")
        throw new RepositoryError("EXECUTOR_RETIRED", "Retired executor cannot send heartbeat");
      if (row.state === "DEAD")
        throw new RepositoryError(
          "INVALID_TRANSITION",
          "Dead executor must register a new incarnation",
        );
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
      if (!row) throw new RepositoryError("NOT_FOUND", "Executor not found");
      if (row.state === state) return row;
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
