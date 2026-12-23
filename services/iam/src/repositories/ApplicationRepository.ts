import { readyOrganization } from "./organization/organizationReadiness.js";
import {
  createQuery,
  createRelayQuery,
  type InferRelayInput,
  type PageInfo,
} from "@zaytra/drizzle-query";
import type { TransactionManager } from "@zaytra/service-runtime";
import { ReadOnly } from "@zaytra/service-runtime";
import { and, eq, inArray, or, sql } from "drizzle-orm";
import type { Database } from "../infrastructure/db/database.js";
import { BaseRepository } from "./BaseRepository.js";
import { application, applicationAuthConfiguration, organization } from "./models/index.js";

export type ApplicationLifecycleStatus = "active" | "archived";
export type ApplicationOrderField = "name" | "displayName" | "createdAt" | "updatedAt";

export interface ApplicationKey {
  id: string;
  organizationId?: string | null;
}

export interface ApplicationAdminRecord {
  id: string;
  organizationId: string;
  name: string;
  displayName: string;
  description: string | null;
  status: ApplicationLifecycleStatus;
  resource: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  archivedAt: string | null;
}

export const applicationRelayQuery = createRelayQuery(
  createQuery(application).include(["id"]).maxLimit(100).defaultLimit(20),
  { name: "application", tieBreaker: "id" },
);

export type ApplicationRelayInput = InferRelayInput<typeof applicationRelayQuery>;

export type ApplicationConnectionInput = ApplicationRelayInput & {
  organizationId: string;
};

export interface ApplicationConnectionResult {
  edges: Array<{ cursor: string; nodeId: string }>;
  pageInfo: PageInfo;
  totalCount: number;
}

const applicationAdminSelection = {
  id: application.id,
  organizationId: application.organizationId,
  name: application.name,
  displayName: application.displayName,
  description: application.description,
  resource: applicationAuthConfiguration.resource,
  revision: applicationAuthConfiguration.revision,
  createdAt: application.createdAt,
  updatedAt: application.updatedAt,
  deletedAt: application.deletedAt,
} as const;

type ApplicationAdminRow = {
  id: string;
  organizationId: string;
  name: string;
  displayName: string;
  description: string | null;
  resource: string;
  revision: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
};

export class ApplicationRepository extends BaseRepository {
  constructor(db: Database, txManager: TransactionManager<Database>) {
    super(db, txManager);
  }

  @ReadOnly()
  async getByKeys(keys: readonly ApplicationKey[]): Promise<ApplicationAdminRecord[]> {
    if (keys.length === 0) {
      return [];
    }
    const groups = new Map<string | null, Set<string>>();
    for (const { id, organizationId } of keys) {
      const group = organizationId ?? null;
      const ids = groups.get(group) ?? new Set<string>();
      ids.add(id);
      groups.set(group, ids);
    }
    const byScope = [...groups].map(([organizationId, ids]) =>
      and(
        organizationId === null ? undefined : eq(application.organizationId, organizationId),
        inArray(application.id, [...ids]),
      ),
    );
    const rows = await this.connection
      .select(applicationAdminSelection)
      .from(application)
      .innerJoin(
        applicationAuthConfiguration,
        eq(applicationAuthConfiguration.applicationId, application.id),
      )
      .innerJoin(organization, eq(organization.id, application.organizationId))
      .where(and(or(...byScope), readyOrganization));
    return rows.map(mapApplicationAdminRow);
  }

  @ReadOnly()
  async getConnection(input: ApplicationConnectionInput): Promise<ApplicationConnectionResult> {
    const [page] = await this.getConnections([input]);
    if (page instanceof Error) {
      throw page;
    }
    return page!;
  }

  @ReadOnly()
  async getConnections(
    inputs: readonly ApplicationConnectionInput[],
  ): Promise<(ApplicationConnectionResult | Error)[]> {
    const maintenance = await this.connection.execute(
      sql`SELECT FROM iam.instance_settings WHERE maintenance LIMIT 1`,
    );
    if (maintenance.rows.length) {
      return inputs.map(() => ({
        edges: [],
        totalCount: 0,
        pageInfo: {
          hasNextPage: false,
          hasPreviousPage: false,
          startCursor: null,
          endCursor: null,
        },
      }));
    }
    const ready = createQuery(organization).subquery({
      select: "id",
      where: {
        deletedAt: { _is: null },
        provisioning: { _eq: false },
        lifecycleState: { _eq: "ACTIVE" },
        suspended: { _eq: false },
      },
    });
    const pages = await applicationRelayQuery.executeConnections(
      this.connection,
      inputs.map(({ organizationId, orderBy, ...pagination }) => ({
        withCount: true,
        input: {
          ...pagination,
          select: ["id"],
          scope: { organizationId: { _eq: organizationId, _in: ready } },
          orderBy: orderBy?.length
            ? orderBy
            : [
                { field: "createdAt", direction: "desc" },
                { field: "id", direction: "asc" },
              ],
        },
      })),
    );
    return pages.map((page) =>
      page instanceof Error
        ? page
        : {
            edges: page.edges.map(({ cursor, node }) => ({ cursor, nodeId: node.id })),
            pageInfo: page.pageInfo,
            totalCount: page.totalCount!,
          },
    );
  }
}

function mapApplicationAdminRow(row: ApplicationAdminRow): ApplicationAdminRecord {
  return {
    id: row.id,
    organizationId: row.organizationId,
    name: row.name,
    displayName: row.displayName,
    description: row.description,
    status: row.deletedAt ? "archived" : "active",
    resource: row.resource,
    revision: row.revision,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    archivedAt: row.deletedAt,
  };
}
