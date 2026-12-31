import { fromEpochMilliseconds } from "@zaytra/drizzle-query/time";
import { and, asc, eq, inArray } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database.js";
import type { TransactionManager } from "@zaytra/service-runtime";
import {
  cdnRoutingRules,
  type CdnRoutingConditions,
  type CdnRoutingRule,
  type CdnTransformOverrides,
  type NewCdnRoutingRule,
} from "./models/index.js";
import { generateUuidV7 } from "./generateUuidV7.js";

export interface CdnRoutingRuleInput {
  cdnConfigurationId: string;
  name: string;
  priority?: number;
  enabled?: boolean;
  conditions?: CdnRoutingConditions;
  transformOverrides?: CdnTransformOverrides;
}

export type CdnRoutingRuleUpdateInput = Partial<Omit<CdnRoutingRuleInput, "cdnConfigurationId">>;

export class CdnRoutingRuleRepository {
  constructor(
    _db: Database,
    private readonly txManager: TransactionManager<Database>,
  ) {}

  private get connection(): Database {
    return this.txManager.getConnection() as Database;
  }

  async findById(assetGroupId: string, id: string): Promise<CdnRoutingRule | null> {
    const rows = await this.connection
      .select()
      .from(cdnRoutingRules)
      .where(and(eq(cdnRoutingRules.assetGroupId, assetGroupId), eq(cdnRoutingRules.id, id)))
      .limit(1);
    return rows[0] ?? null;
  }

  async findByIds(assetGroupId: string, ids: readonly string[]): Promise<CdnRoutingRule[]> {
    if (ids.length === 0) {
      return [];
    }
    return this.connection
      .select()
      .from(cdnRoutingRules)
      .where(
        and(eq(cdnRoutingRules.assetGroupId, assetGroupId), inArray(cdnRoutingRules.id, [...ids])),
      );
  }

  async getAll(assetGroupId: string): Promise<CdnRoutingRule[]> {
    return this.connection
      .select()
      .from(cdnRoutingRules)
      .where(eq(cdnRoutingRules.assetGroupId, assetGroupId))
      .orderBy(asc(cdnRoutingRules.priority), asc(cdnRoutingRules.id));
  }

  async getEnabled(assetGroupId: string): Promise<CdnRoutingRule[]> {
    return this.connection
      .select()
      .from(cdnRoutingRules)
      .where(and(eq(cdnRoutingRules.assetGroupId, assetGroupId), eq(cdnRoutingRules.enabled, true)))
      .orderBy(asc(cdnRoutingRules.priority), asc(cdnRoutingRules.id));
  }

  /** Returns null when the asset group already has a rule with this name. */
  async create(assetGroupId: string, input: CdnRoutingRuleInput): Promise<CdnRoutingRule | null> {
    const id = await generateUuidV7(this.connection);
    const rows = await this.connection
      .insert(cdnRoutingRules)
      .values({
        id,
        assetGroupId,
        cdnConfigurationId: input.cdnConfigurationId,
        name: input.name,
        priority: input.priority ?? 0,
        enabled: input.enabled ?? true,
        conditions: input.conditions ?? {},
        transformOverrides: input.transformOverrides ?? {},
      })
      .onConflictDoNothing({ target: [cdnRoutingRules.assetGroupId, cdnRoutingRules.name] })
      .returning();
    return rows[0] ?? null;
  }

  async update(
    assetGroupId: string,
    id: string,
    input: CdnRoutingRuleUpdateInput,
  ): Promise<CdnRoutingRule | null> {
    const values: Partial<NewCdnRoutingRule> = {
      ...input,
      updatedAt: fromEpochMilliseconds(Date.now()),
    };
    // A savepoint keeps the outer transaction usable when the new name is taken.
    return this.connection.transaction(async (tx) => {
      const rows = await tx
        .update(cdnRoutingRules)
        .set(values)
        .where(and(eq(cdnRoutingRules.assetGroupId, assetGroupId), eq(cdnRoutingRules.id, id)))
        .returning();
      return rows[0] ?? null;
    });
  }

  async delete(assetGroupId: string, id: string): Promise<boolean> {
    const rows = await this.connection
      .delete(cdnRoutingRules)
      .where(and(eq(cdnRoutingRules.assetGroupId, assetGroupId), eq(cdnRoutingRules.id, id)))
      .returning({ id: cdnRoutingRules.id });
    return rows.length > 0;
  }
}
