import { and, desc, eq, inArray, ne, sql, type SQL } from "drizzle-orm";
import type { AppInstallationStatus } from "@zaytra/app-sdk";
import { Invalidates } from "@zaytra/cache";
import type { TransactionManager } from "@zaytra/service-runtime";
import type { AppInstallationRecord } from "../../control-plane/types.js";
import { installationTags } from "../../cache/installationContextCache.js";
import type { Database } from "../../infrastructure/db/database.js";
import { BaseRepository } from "../BaseRepository.js";
import { appInstallations, type AppInstallationModel } from "../models/index.js";

export interface CreateAppInstallationInput {
  readonly appCode: string;
  readonly organizationId: string;
  readonly projectId: string;
  readonly status: AppInstallationStatus;
  readonly targetVersion: string;
  readonly configuration: Readonly<Record<string, unknown>>;
  readonly installedByUserId?: string;
}

export type UpdateAppInstallationInput = {
  -readonly [
    Key in keyof Pick<
      AppInstallationRecord,
      | "status"
      | "installedVersion"
      | "targetVersion"
      | "manifestHash"
      | "configuration"
      | "installedByUserId"
      | "healthStatus"
      | "lastErrorCode"
      | "lastErrorMessage"
      | "installedAt"
      | "suspendedAt"
      | "uninstalledAt"
    >
  ]?: Pick<
    AppInstallationRecord,
    | "status"
    | "installedVersion"
    | "targetVersion"
    | "manifestHash"
    | "configuration"
    | "installedByUserId"
    | "healthStatus"
    | "lastErrorCode"
    | "lastErrorMessage"
    | "installedAt"
    | "suspendedAt"
    | "uninstalledAt"
  >[Key];
};

export class AppInstallationRepository extends BaseRepository {
  constructor(db: Database, txManager: TransactionManager<Database>) {
    super(db, txManager);
  }

  async lockInstallSlot(projectId: string, appCode: string): Promise<void> {
    const lockKey = `apps:installation:${projectId}:${appCode}`;
    await this.connection.execute(sql`
      SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))
    `);
  }

  async findById(id: string): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(eq(appInstallations.id, id))
      .limit(1);
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  /**
   * GraphQL-facing lookup scoped to the current project.
   */
  async findByIdForProject(id: string): Promise<AppInstallationRecord | null> {
    return this.findByIdAndProject(id, this.projectId);
  }

  async findByIdAndProject(id: string, projectId: string): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(and(eq(appInstallations.projectId, projectId), eq(appInstallations.id, id)))
      .limit(1);
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  async getByIdsForProject(ids: readonly string[]): Promise<AppInstallationRecord[]> {
    if (ids.length === 0) {
      return [];
    }
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(
        and(
          eq(appInstallations.projectId, this.projectId),
          inArray(appInstallations.id, [...new Set(ids)]),
        ),
      );
    return rows.map(mapInstallation);
  }

  async lockById(id: string): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(eq(appInstallations.id, id))
      .limit(1)
      .for("update");
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  async lockByIdForProject(id: string): Promise<AppInstallationRecord | null> {
    return this.lockByIdAndProject(id, this.projectId);
  }

  async lockByIdAndProject(id: string, projectId: string): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(and(eq(appInstallations.projectId, projectId), eq(appInstallations.id, id)))
      .limit(1)
      .for("update");
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  async findNonTerminalByProjectAndAppForUpdate(
    projectId: string,
    appCode: string,
  ): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(
        and(
          eq(appInstallations.projectId, projectId),
          eq(appInstallations.appCode, appCode),
          ne(appInstallations.status, "UNINSTALLED"),
        ),
      )
      .limit(1)
      .for("update");
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  async findNonTerminalByProjectAndApp(
    projectId: string,
    appCode: string,
  ): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(
        and(
          eq(appInstallations.projectId, projectId),
          eq(appInstallations.appCode, appCode),
          ne(appInstallations.status, "UNINSTALLED"),
        ),
      )
      .limit(1);
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  async findNonTerminalByAppForProject(appCode: string): Promise<AppInstallationRecord | null> {
    return this.findNonTerminalByProjectAndApp(this.projectId, appCode);
  }

  async getNonTerminalByAppCodesForProject(
    appCodes: readonly string[],
  ): Promise<AppInstallationRecord[]> {
    if (appCodes.length === 0) {
      return [];
    }
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(
        and(
          eq(appInstallations.projectId, this.projectId),
          inArray(appInstallations.appCode, [...new Set(appCodes)]),
          ne(appInstallations.status, "UNINSTALLED"),
        ),
      );
    return rows.map(mapInstallation);
  }

  listByProject(
    projectId: string,
    statuses?: readonly AppInstallationStatus[],
  ): Promise<AppInstallationRecord[]> {
    return this.list(eq(appInstallations.projectId, projectId), statuses);
  }

  listByOrganization(
    organizationId: string,
    statuses?: readonly AppInstallationStatus[],
  ): Promise<AppInstallationRecord[]> {
    return this.list(eq(appInstallations.organizationId, organizationId), statuses);
  }

  @Invalidates<[CreateAppInstallationInput], AppInstallationRecord>(({ result }) =>
    installationTags(result),
  )
  async create(input: CreateAppInstallationInput): Promise<AppInstallationRecord> {
    const rows = await this.connection
      .insert(appInstallations)
      .values({
        appCode: input.appCode,
        organizationId: input.organizationId,
        projectId: input.projectId,
        status: input.status,
        targetVersion: input.targetVersion,
        configuration: { ...input.configuration },
        installedByUserId: input.installedByUserId ?? null,
      })
      .returning();
    return mapInstallation(requiredRow(rows[0], "App installation"));
  }

  @Invalidates<[string, UpdateAppInstallationInput], AppInstallationRecord | null>(({ result }) =>
    result ? installationTags(result) : [],
  )
  async update(
    id: string,
    input: UpdateAppInstallationInput,
  ): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .update(appInstallations)
      .set({
        ...input,
        configuration: input.configuration === undefined ? undefined : { ...input.configuration },
        updatedAt: new Date().toISOString(),
      })
      .where(eq(appInstallations.id, id))
      .returning();
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  @Invalidates<[string, UpdateAppInstallationInput], AppInstallationRecord | null>(({ result }) =>
    result ? installationTags(result) : [],
  )
  async updateForProject(
    id: string,
    input: UpdateAppInstallationInput,
  ): Promise<AppInstallationRecord | null> {
    const rows = await this.connection
      .update(appInstallations)
      .set({
        ...input,
        configuration: input.configuration === undefined ? undefined : { ...input.configuration },
        updatedAt: new Date().toISOString(),
      })
      .where(and(eq(appInstallations.projectId, this.projectId), eq(appInstallations.id, id)))
      .returning();
    return rows[0] ? mapInstallation(rows[0]) : null;
  }

  private async list(
    scope: SQL,
    statuses?: readonly AppInstallationStatus[],
  ): Promise<AppInstallationRecord[]> {
    const statusCondition =
      statuses && statuses.length > 0 ? inArray(appInstallations.status, [...statuses]) : undefined;
    const rows = await this.connection
      .select()
      .from(appInstallations)
      .where(and(scope, statusCondition))
      .orderBy(desc(appInstallations.createdAt));
    return rows.map(mapInstallation);
  }
}

function mapInstallation(row: AppInstallationModel): AppInstallationRecord {
  return {
    ...row,
    configuration: Object.freeze({ ...row.configuration }),
  };
}

function requiredRow<T>(row: T | undefined, name: string): T {
  if (!row) {
    throw new Error(`${name} was not returned by PostgreSQL`);
  }
  return row;
}
