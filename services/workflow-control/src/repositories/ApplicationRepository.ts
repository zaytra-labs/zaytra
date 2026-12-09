import { and, eq, gt, inArray, sql } from "drizzle-orm";
import {
  createQuery,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import { BaseRepository } from "./BaseRepository.js";
import { application, type NewApplication } from "./models/index.js";
import { page, pageLimit, type PageInput } from "./common.js";

const applicationQuery = createQuery(application).include(["id"]).maxLimit(100).defaultLimit(20);

export const applicationRelayQuery = createRelayQuery(applicationQuery, {
  name: "workflowControl.application",
  tieBreaker: "id",
});
export type ApplicationConnectionInput = InferRelayInput<typeof applicationRelayQuery>;
export interface ApplicationConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

export type RegisterApplication = Pick<
  NewApplication,
  | "id"
  | "name"
  | "environment"
  | "databaseRef"
  | "systemSchema"
  | "enabled"
  | "executorTimeoutSeconds"
>;

export class ApplicationRepository extends BaseRepository {
  async getConnection(input: ApplicationConnectionInput): Promise<ApplicationConnectionResult> {
    const relayInput: ApplicationConnectionInput = {
      ...input,
      first: input.first == null && input.last == null ? 20 : input.first,
      orderBy: input.orderBy ?? [
        { field: "createdAt", direction: "desc" },
        { field: "id", direction: "desc" },
      ],
    };
    const [result, totalCount] = await Promise.all([
      applicationRelayQuery.execute(this.connection, relayInput),
      applicationRelayQuery.count(this.connection, { where: input.where }),
    ]);
    return {
      edges: result.edges.map(({ cursor, node }) => ({ cursor, nodeId: node.id })),
      pageInfo: result.pageInfo,
      totalCount,
    };
  }

  async findById(id: string) {
    return (
      (await this.connection.select().from(application).where(eq(application.id, id)))[0] ?? null
    );
  }

  async findByIdentity(
    input: Pick<RegisterApplication, "name" | "environment" | "databaseRef" | "systemSchema">,
  ) {
    return (
      (
        await this.connection
          .select()
          .from(application)
          .where(
            and(
              eq(application.name, input.name),
              eq(application.environment, input.environment),
              eq(application.databaseRef, input.databaseRef),
              eq(application.systemSchema, input.systemSchema ?? "dbos"),
            ),
          )
      )[0] ?? null
    );
  }

  async getByIds(ids: readonly string[]) {
    if (!ids.length) return [];
    return this.connection
      .select()
      .from(application)
      .where(inArray(application.id, [...ids]));
  }

  async list(input: PageInput & { environment?: string; enabled?: boolean } = {}) {
    const limit = pageLimit(input.limit);
    const rows = await this.connection
      .select()
      .from(application)
      .where(
        and(
          input.after === undefined ? undefined : gt(application.id, input.after),
          input.environment === undefined
            ? undefined
            : eq(application.environment, input.environment),
          input.enabled === undefined ? undefined : eq(application.enabled, input.enabled),
        ),
      )
      .orderBy(application.id)
      .limit(limit + 1);
    return page(rows, limit, (row) => row.id);
  }

  /**
   * Repeated registration of a source returns the existing identity and does not change settings.
   */
  async register(input: RegisterApplication) {
    return this.txManager.run(async () => {
      const [created] = await this.connection
        .insert(application)
        .values({
          id: input.id,
          name: input.name,
          environment: input.environment,
          databaseRef: input.databaseRef,
          systemSchema: input.systemSchema,
          enabled: input.enabled,
          executorTimeoutSeconds: input.executorTimeoutSeconds,
        })
        .onConflictDoNothing({
          target: [
            application.environment,
            application.databaseRef,
            application.systemSchema,
            application.name,
          ],
        })
        .returning();
      return created ?? (await this.findByIdentity(input))!;
    });
  }

  async updateSettings(
    id: string,
    input: Pick<NewApplication, "enabled" | "executorTimeoutSeconds">,
  ) {
    return this.txManager.run(async () => {
      await this.lockApplication(id);
      return (
        await this.connection
          .update(application)
          .set({
            enabled: input.enabled,
            executorTimeoutSeconds: input.executorTimeoutSeconds,
            updatedAt: sql`clock_timestamp()`,
          })
          .where(eq(application.id, id))
          .returning()
      )[0];
    });
  }

  /**
   * The callback contains only database work; authorization and DBOS belong to the command layer.
   */
  async withLock<T>(id: string, work: () => Promise<T>): Promise<T> {
    return this.txManager.run(async () => {
      await this.lockApplication(id);
      return work();
    });
  }
}
